import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { GitCommitHorizontal, Lock, Search, Unlock, X } from "lucide-react";
import { notificationActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { GitHubClient, GitHubError } from "../../services/github";
import {
  branchNameProblem,
  checkBranch,
  detectChanges,
  loadBaseline,
  pushChanges,
  type Baseline,
  type BranchState,
  type FileChange,
  type PushResult,
  type PushStage,
} from "../../services/github/push";
import type { FileId } from "../../types/ids";
import type { VaultSnapshot } from "../../types/vault";
import { useDialogChrome } from "../Projects/useDialogChrome";
import styles from "../Projects/Projects.module.css";
import extra from "./Git.module.css";
import { localFiles, pushErrorText, STAGE_TEXT, suggestBranchName } from "./pushModel";

const TOKEN_URL = "https://github.com/settings/personal-access-tokens/new";
const STATUS_MARK = { added: "A", modified: "M", deleted: "D" } as const;
const STATUS_WORD = { added: "Added", modified: "Modified", deleted: "Deleted" } as const;

interface Checked {
  baseline: Baseline;
  changes: FileChange[];
  branch: BranchState | null;
}

interface Props {
  onClose: () => void;
}

/**
 * Commit & Push for a project imported from GitHub. The saved token never reaches this component: the
 * vault's worker adds it to each request (`vault.fetchFor`). A one-time token lives in this component's
 * state only and is gone when the dialog closes.
 */
export function CommitPushDialog({ onClose }: Props) {
  const { store, workspace, vault } = useAppServices();
  const titleId = useId();
  const errorId = useId();
  const projectId = workspace.projects.activeProjectId;
  const project = projectId === null ? undefined : workspace.projects.get(projectId);
  const source = project?.source;

  const snapshot = useSyncExternalStore(
    vault?.subscribe ?? NO_SUBSCRIBE,
    vault?.getSnapshot ?? (() => EMPTY_SNAPSHOT),
    () => EMPTY_SNAPSHOT,
  );
  const items = useMemo(() => snapshot.items.filter((i) => i.kind === "github-token" && i.allowedOrigin === "https://api.github.com"), [snapshot.items]);

  const [mode, setMode] = useState<"saved" | "token">(() => (vault !== undefined && snapshot.status !== "absent" ? "saved" : "token"));
  const [itemId, setItemId] = useState<string>("");
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [message, setMessage] = useState("");
  const [target, setTarget] = useState<"current" | "new">("current");
  const [branchName, setBranchName] = useState(() => suggestBranchName());
  const [openPr, setOpenPr] = useState(false);
  const [checkedPaths, setCheckedPaths] = useState<Set<string>>(new Set());
  const [state, setState] = useState<Checked | null>(null);
  const [checking, setChecking] = useState(false);
  const [stage, setStage] = useState<PushStage | null>(null);
  const [result, setResult] = useState<PushResult | null>(null);
  /** False when the push worked but the project could not record the new commit (setSource failed). */
  const [recorded, setRecorded] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  const abortRef = useRef<AbortController | null>(null);
  const idByPath = useRef<Map<string, FileId>>(new Map());
  const localRef = useRef<ReturnType<typeof localFiles>["files"]>([]);
  const pushing = stage !== null;

  const close = useCallback(() => {
    if (!pushing) onClose();
  }, [pushing, onClose]);
  useDialogChrome(close);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      abortRef.current?.abort(); // honoured until the branch is updated
    };
  }, []);

  // Without a saved vault the saved-token option cannot be used.
  useEffect(() => {
    if (mode === "saved" && (vault === undefined || snapshot.status === "absent")) setMode("token");
  }, [mode, vault, snapshot.status]);
  useEffect(() => {
    if (items.length > 0 && !items.some((i) => i.id === itemId)) setItemId(items[0]!.id);
  }, [items, itemId]);

  const acceptChanges = useCallback((changes: FileChange[]) => {
    setCheckedPaths(new Set(changes.filter((c) => c.defaultChecked).map((c) => c.path)));
  }, []);

  // Save edits, then compare with the manifest. Projects with a manifest need no network for this.
  useEffect(() => {
    if (source === undefined) return;
    let cancelled = false;
    void (async () => {
      try {
        await workspace.files.saveDirty();
        const local = localFiles(workspace.files);
        localRef.current = local.files;
        idByPath.current = local.idByPath;
        if (source.files === undefined) return;
        const baseline: Baseline = { files: source.files, fallback: false };
        const changes = await detectChanges(local.files, baseline);
        if (cancelled) return;
        setState({ baseline, changes, branch: null });
        acceptChanges(changes);
      } catch (e) {
        if (!cancelled) setError(pushErrorText(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const authReady = mode === "saved" ? snapshot.status === "unlocked" && itemId !== "" : token.trim() !== "";

  const makeClient = (signal: AbortSignal, cancelledMessage: string): GitHubClient | null => {
    if (mode === "saved") {
      if (vault === undefined || itemId === "") return null;
      return new GitHubClient({ authenticated: true, fetch: vault.fetchFor(itemId), signal, cancelledMessage });
    }
    return new GitHubClient({ token, signal, cancelledMessage });
  };

  const begin = () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    return controller;
  };

  const check = useCallback(async () => {
    if (source === undefined || !authReady) return;
    const controller = begin();
    const client = makeClient(controller.signal, "The check was cancelled.");
    if (client === null) return;
    setChecking(true);
    setError(null);
    try {
      const baseline = state?.baseline ?? (await loadBaseline(client, source));
      const changes = state?.changes ?? (await detectChanges(localRef.current, baseline));
      const branch = await checkBranch(client, source);
      if (controller.signal.aborted) return;
      setState({ baseline, changes, branch });
      if (state === null) acceptChanges(changes);
      if (branch.state !== "ok") setTarget("new");
    } catch (e) {
      if (!controller.signal.aborted) setError(pushErrorText(e));
    } finally {
      if (abortRef.current === controller) setChecking(false);
    }
  }, [source, authReady, mode, itemId, token, state]);

  // A saved token that is ready (vault unlocked) is checked without another tap.
  const autoChecked = useRef(false);
  useEffect(() => {
    if (mode === "saved" && authReady && state?.branch == null && !autoChecked.current) {
      autoChecked.current = true;
      void check();
    }
  }, [mode, authReady, state, check]);

  const onUnlock = async (event: FormEvent) => {
    event.preventDefault();
    if (vault === undefined || password === "" || unlocking) return;
    setUnlocking(true);
    setError(null);
    try {
      await vault.unlock(password);
      autoChecked.current = false;
    } catch (e) {
      setError(pushErrorText(e));
    } finally {
      setPassword("");
      setUnlocking(false);
    }
  };

  const selected = useMemo(() => (state?.changes ?? []).filter((c) => checkedPaths.has(c.path)), [state, checkedPaths]);
  const branchState = state?.branch ?? null;
  const mustCreateBranch = branchState !== null && branchState.state !== "ok";
  const effectiveTarget = mustCreateBranch ? "new" : target;
  const branchProblem = effectiveTarget === "new" ? branchNameProblem(branchName) : null;
  const canPush =
    online &&
    !pushing &&
    result === null &&
    authReady &&
    branchState !== null &&
    selected.length > 0 &&
    message.trim() !== "" &&
    branchProblem === null;

  const onPush = async () => {
    if (!canPush || source === undefined || state === null || project === undefined) return;
    const controller = begin();
    const client = makeClient(controller.signal, "The push was cancelled.");
    if (client === null) return;
    setError(null);
    setStage("checking");
    try {
      await workspace.files.saveDirty();
      const pushed = await pushChanges(client, {
        source,
        changes: selected,
        baseline: state.baseline.files,
        message: message.trim(),
        target: effectiveTarget === "new" ? { kind: "new", name: branchName.trim() } : { kind: "current" },
        openPullRequest: effectiveTarget === "new" && openPr,
        signal: controller.signal,
        onStage: setStage,
      });
      try {
        await workspace.projects.setSource(project.id, pushed.source);
      } catch (e) {
        setRecorded(false);
        notificationActions.push(store, "error", `The push worked, but the project could not record it: ${pushErrorText(e)}`);
      }
      setToken("");
      setResult(pushed);
    } catch (e) {
      if (e instanceof GitHubError && e.kind === "moved") {
        setState({ ...state, branch: { state: "moved", head: "" } });
        setTarget("new");
      }
      if (!(e instanceof GitHubError && e.kind === "aborted")) setError(pushErrorText(e));
    } finally {
      setStage(null);
    }
  };

  const openFile = (path: string) => {
    const id = idByPath.current.get(path);
    if (id === undefined || pushing) return;
    workspace.tabs.open(id);
    onClose();
  };

  const toggle = (path: string, on: boolean) =>
    setCheckedPaths((prev) => {
      const next = new Set(prev);
      if (on) next.add(path);
      else next.delete(path);
      return next;
    });

  if (source === undefined) {
    return (
      <div className={styles.overlay}>
        <div className={styles.scrim} aria-hidden="true" onClick={onClose} />
        <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={styles.dialog}>
          <h2 id={titleId} className={styles.title}>
            Commit &amp; Push
          </h2>
          <p>This project was not imported from GitHub, so there is nothing to push to.</p>
          <div className={styles.actions}>
            <button type="button" className={styles.button} onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  const repo = `${source.owner}/${source.repo}`;
  const fallback = state?.baseline.fallback === true;
  const locked = mode === "saved" && snapshot.status === "locked";
  const noItems = mode === "saved" && snapshot.status === "unlocked" && items.length === 0;

  return (
    <div className={styles.overlay}>
      <div className={styles.scrim} data-testid="push-dialog-scrim" aria-hidden="true" onClick={close} />
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={`${styles.dialog} ${styles.wide}`}>
        <h2 id={titleId} className={styles.title}>
          Commit &amp; Push
        </h2>
        {!online && (
          <p role="alert" className={styles.error}>
            You are offline. Pushing needs a connection to GitHub.
          </p>
        )}

        {result !== null ? (
          <div className={styles.scroll} data-scroll-container data-testid="push-result">
            <p className={extra.success} role="status">
              Pushed {result.branch === source.ref && !openPr ? "to" : "to the new branch"} <b>{result.branch}</b> in {repo}.
            </p>
            <a className={extra.link} href={result.commitUrl} target="_blank" rel="noopener noreferrer">
              View the commit on GitHub
            </a>
            {result.pullRequest !== undefined && (
              <div>
                <a className={extra.link} href={result.pullRequest.url} target="_blank" rel="noopener noreferrer">
                  View pull request #{result.pullRequest.number}
                </a>
              </div>
            )}
            {result.pullRequestError !== undefined && (
              <p role="alert" className={styles.error}>
                The commit and branch were created, but the pull request was not opened: {result.pullRequestError}
              </p>
            )}
            {recorded ? (
              <p className={extra.notice}>This project now points at the new commit, so the next push starts from here.</p>
            ) : (
              <p role="alert" className={styles.error}>
                The push worked, but the project could not record the new commit. Before the next push, import the repository again.
              </p>
            )}
          </div>
        ) : (
          <div className={styles.scroll} data-scroll-container>
            <p className={extra.hint}>
              <b>{repo}</b> · branch {source.ref}
              {source.path !== "" ? ` · folder ${source.path}` : ""}
            </p>

            <fieldset className={extra.group}>
              <legend>Token</legend>
              <label className={extra.choice}>
                <input
                  type="radio"
                  name="push-auth"
                  checked={mode === "saved"}
                  disabled={pushing || vault === undefined || snapshot.status === "absent"}
                  onChange={() => setMode("saved")}
                />
                Saved token{vault === undefined || snapshot.status === "absent" ? " (no credential vault yet)" : ""}
              </label>
              <label className={extra.choice}>
                <input type="radio" name="push-auth" checked={mode === "token"} disabled={pushing} onChange={() => setMode("token")} />
                One-time token
              </label>
            </fieldset>

            {mode === "token" && (
              <form
                className={extra.field}
                onSubmit={(e) => {
                  e.preventDefault();
                  void check();
                }}
              >
                <label className={styles.label}>
                  Paste token
                  <input
                    className={styles.input}
                    type="password"
                    autoComplete="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={token}
                    disabled={pushing}
                    onChange={(e) => setToken(e.target.value)}
                  />
                </label>
                <p className={extra.hint}>
                  Used for this push only and never saved. It is sent only to api.github.com. Create a{" "}
                  <a href={TOKEN_URL} target="_blank" rel="noopener noreferrer">
                    fine-grained token
                  </a>{" "}
                  with <b>Contents: read and write</b> (and <b>Pull requests: read and write</b> to open a pull request) on {repo}.
                </p>
              </form>
            )}

            {locked && (
              <form className={extra.field} onSubmit={(e) => void onUnlock(e)}>
                <label className={styles.label}>
                  Vault password
                  <input
                    className={styles.input}
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    disabled={unlocking}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
                <p className={extra.hint}>
                  {snapshot.attemptsLeft !== null ? `${snapshot.attemptsLeft} ${snapshot.attemptsLeft === 1 ? "attempt" : "attempts"} left before the vault is erased.` : "Unlock the credential vault to use a saved token."}
                </p>
                <button type="submit" className={`${styles.button} ${styles.primary} ${extra.field}`} disabled={unlocking || password === ""}>
                  <Unlock size={16} aria-hidden="true" />
                  {unlocking ? "Unlocking…" : "Unlock vault"}
                </button>
              </form>
            )}

            {mode === "saved" && snapshot.status === "unlocked" && items.length > 0 && (
              <label className={`${styles.label} ${extra.field}`}>
                Saved token
                <select className={styles.input} value={itemId} disabled={pushing} onChange={(e) => setItemId(e.target.value)}>
                  {items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {noItems && (
              <p className={extra.hint}>
                <Lock size={14} aria-hidden="true" /> The vault has no GitHub token yet. Add one in Settings, or use a one-time token.
              </p>
            )}

            {(mode === "token" || state?.branch === null) && (
              <button
                type="button"
                className={`${styles.button} ${extra.field}`}
                disabled={!online || !authReady || checking || pushing}
                onClick={() => void check()}
              >
                <Search size={16} aria-hidden="true" />
                {checking ? "Checking…" : "Check GitHub"}
              </button>
            )}

            {state !== null && (
              <>
                <fieldset className={extra.group}>
                  <legend>
                    Changed files ({selected.length} of {state.changes.length} selected)
                  </legend>
                  {state.changes.length === 0 ? (
                    <p className={extra.hint}>No changes since the last import or push.</p>
                  ) : (
                    <ul className={extra.files} data-testid="push-files">
                      {state.changes.map((c) => (
                        <li key={c.path} className={extra.file}>
                          <input
                            type="checkbox"
                            aria-label={`Include ${c.path}`}
                            checked={checkedPaths.has(c.path)}
                            disabled={pushing}
                            onChange={(e) => toggle(c.path, e.target.checked)}
                          />
                          <span className={`${extra.badge} ${extra[c.status]}`} role="img" aria-label={STATUS_WORD[c.status]}>
                            {STATUS_MARK[c.status]}
                          </span>
                          {c.status === "deleted" ? (
                            <span className={extra.fileButton}>{c.path}</span>
                          ) : (
                            <button type="button" className={extra.fileButton} disabled={pushing} onClick={() => openFile(c.path)}>
                              {c.path}
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {fallback && state.changes.some((c) => c.status === "deleted") && (
                    <p className={extra.notice}>
                      This project was imported before JSPro recorded its files, so deleted files are unticked. Tick a file only if you meant to delete it.
                    </p>
                  )}
                </fieldset>

                <label className={`${styles.label} ${extra.field}`}>
                  Commit message
                  <textarea
                    className={`${styles.input} ${extra.textarea}`}
                    value={message}
                    disabled={pushing}
                    placeholder="Describe what you changed"
                    onChange={(e) => setMessage(e.target.value)}
                  />
                </label>

                {branchState !== null && (
                  <fieldset className={extra.group}>
                    <legend>Branch</legend>
                    <label className={extra.choice}>
                      <input
                        type="radio"
                        name="push-branch"
                        checked={effectiveTarget === "current"}
                        disabled={pushing || mustCreateBranch}
                        onChange={() => {
                          setTarget("current");
                          setOpenPr(false);
                        }}
                      />
                      Commit to {source.ref}
                    </label>
                    <label className={extra.choice}>
                      <input type="radio" name="push-branch" checked={effectiveTarget === "new"} disabled={pushing} onChange={() => setTarget("new")} />
                      New branch
                    </label>
                    {mustCreateBranch && (
                      <p role="status" className={extra.notice}>
                        {branchState.state === "moved"
                          ? `${source.ref} has new commits on GitHub that this project does not have, so JSPro will not commit on top of it. Push to a new branch and open a pull request instead.`
                          : `${source.ref} is not a branch on GitHub, so changes need a new branch.`}
                      </p>
                    )}
                    {effectiveTarget === "new" && (
                      <label className={`${styles.label} ${extra.field}`}>
                        New branch name
                        <input
                          className={styles.input}
                          type="text"
                          value={branchName}
                          disabled={pushing}
                          autoCapitalize="off"
                          autoCorrect="off"
                          autoComplete="off"
                          spellCheck={false}
                          aria-invalid={branchProblem !== null}
                          onChange={(e) => setBranchName(e.target.value)}
                        />
                      </label>
                    )}
                    {branchProblem !== null && effectiveTarget === "new" && (
                      <p role="alert" className={styles.error}>
                        {branchProblem}
                      </p>
                    )}
                    <label className={extra.choice}>
                      <input
                        type="checkbox"
                        checked={effectiveTarget === "new" && openPr}
                        disabled={pushing || effectiveTarget !== "new"}
                        onChange={(e) => setOpenPr(e.target.checked)}
                      />
                      Open a pull request
                    </label>
                    {effectiveTarget !== "new" && <p className={extra.hint}>A pull request needs a new branch.</p>}
                  </fieldset>
                )}
              </>
            )}
          </div>
        )}

        {error !== null && (
          <p id={errorId} role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {pushing && stage !== null && (
          <div className={extra.progress}>
            <progress aria-label="Push progress" />
            <span role="status">{STAGE_TEXT[stage]}</span>
          </div>
        )}
        <div className={styles.actions}>
          {result !== null ? (
            <button type="button" className={`${styles.button} ${styles.primary}`} onClick={onClose}>
              Close
            </button>
          ) : (
            <>
              {pushing ? (
                <button
                  type="button"
                  className={styles.button}
                  disabled={stage === "updating" || stage === "pull-request"}
                  onClick={() => abortRef.current?.abort()}
                >
                  <X size={16} aria-hidden="true" />
                  Cancel push
                </button>
              ) : (
                <button type="button" className={styles.button} onClick={onClose}>
                  <X size={16} aria-hidden="true" />
                  Close
                </button>
              )}
              <button type="button" className={`${styles.button} ${styles.primary}`} disabled={!canPush} onClick={() => void onPush()}>
                <GitCommitHorizontal size={16} aria-hidden="true" />
                Commit &amp; Push
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const NO_SUBSCRIBE = () => () => undefined;
const EMPTY_SNAPSHOT: VaultSnapshot = { status: "absent", attemptsLeft: null, items: [] };
