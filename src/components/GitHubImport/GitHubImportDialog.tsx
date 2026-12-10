import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Download, GitBranch, KeyRound, Search, X } from "lucide-react";
import { notificationActions, projectDialogActions } from "../../app/appStore";
import { openProject, projectNameTaken, suggestProjectName } from "../../app/projectCommands";
import { useAppServices } from "../../app/StoreContext";
import {
  cleanSubdir,
  GitHubClient,
  GitHubError,
  importRepository,
  listFolders,
  loadRepository,
  parseRepoInput,
  planImport,
  vaultBackedFetch,
  type ImportPlan,
  type LoadedRepository,
  type ParsedRepoInput,
} from "../../services/github";
import { formatResetTime } from "../../services/github/errors";
import { useVault } from "../../hooks/useVault";
import { GITHUB_TOKEN_ORIGIN, vaultErrorMessage } from "../Vault/vaultUi";
import { VaultCreateForm, VaultUnlockForm } from "../Vault/VaultForms";
import { useDialogChrome } from "../Projects/useDialogChrome";
import styles from "../Projects/Projects.module.css";
import extra from "./GitHubImport.module.css";

const TOKEN_URL = "https://github.com/settings/personal-access-tokens/new";
const MAX_SHOWN = 200;

function errorText(e: unknown): string {
  if (e instanceof GitHubError) return e.message;
  if (e instanceof Error && e.name === "ProjectServiceError") return e.message;
  return "The import failed. Check storage and try again.";
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

/**
 * Import from GitHub. One screen: repository input and Load; then summary, branch, subfolder, project
 * name, optional token, preview, Import. The token lives only in this component's state, so it is
 * gone when the dialog closes; it is never put in the store, storage or a URL.
 */
export function GitHubImportDialog() {
  const { store, workspace } = useAppServices();
  const online = useOnline();
  const [input, setInput] = useState("");
  const [token, setToken] = useState("");
  const { client: vault, snapshot: vaultSnapshot } = useVault();
  /** Id of the saved vault token chosen for this import, or "" for none. */
  const [savedId, setSavedId] = useState("");
  const [vaultForm, setVaultForm] = useState<"unlock" | "create" | null>(null);
  const [saveToVault, setSaveToVault] = useState(false);
  const [saveLabel, setSaveLabel] = useState("GitHub token");
  const [parsed, setParsed] = useState<ParsedRepoInput | null>(null);
  const [loaded, setLoaded] = useState<LoadedRepository | null>(null);
  const [branch, setBranch] = useState("");
  const [subdir, setSubdir] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const errorId = useId();
  const importing = progress !== null;

  const close = () => projectDialogActions.closeDialog(store);
  useDialogChrome(close);
  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
    // Closing or leaving mid-request cancels it; an import in flight removes its half-made project.
    return () => abortRef.current?.abort();
  }, []);

  const begin = () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    return controller;
  };
  const unlocked = vaultSnapshot.status === "unlocked";
  const savedTokens = useMemo(() => vaultSnapshot.items.filter((i) => i.kind === "github-token"), [vaultSnapshot.items]);
  const usingSaved = savedId !== "";
  // A chosen saved token that was removed (or whose vault was erased) is dropped; a locked vault keeps the choice but blocks the import.
  useEffect(() => {
    if (savedId !== "" && vaultSnapshot.status !== "locked" && !savedTokens.some((i) => i.id === savedId)) setSavedId("");
  }, [savedId, savedTokens, vaultSnapshot.status]);
  const savedBlocked = usingSaved && !unlocked;
  /** What the requests use for credentials: the vault's worker for a saved token, else the session-only field. */
  const credentials = (): { token?: string; authenticated?: boolean; fetch?: typeof fetch } =>
    usingSaved && vault !== null
      ? { authenticated: true, fetch: vaultBackedFetch(vault, savedId) }
      : token.trim() !== ""
        ? { token }
        : {};
  const client = (signal: AbortSignal) => new GitHubClient({ ...credentials(), signal });

  const plan = useMemo<{ plan: ImportPlan | null; problem: string | null }>(() => {
    if (loaded === null) return { plan: null, problem: null };
    try {
      return {
        plan: planImport(loaded.tree, { owner: loaded.repo.owner, repo: loaded.repo.repo, commitSha: loaded.commitSha }, { subdir }),
        problem: null,
      };
    } catch (e) {
      return { plan: null, problem: errorText(e) };
    }
  }, [loaded, subdir]);

  const folders = useMemo(() => (loaded === null ? [] : listFolders(loaded.tree).slice(0, 500)), [loaded]);

  const load = async (target: ParsedRepoInput, ref?: string) => {
    const controller = begin();
    setLoading(true);
    setError(null);
    try {
      const gh = client(controller.signal);
      const result = await loadRepository(gh, target, {
        ...(ref !== undefined ? { ref } : {}),
        ...(ref !== undefined ? { subdir } : {}),
        ...(ref !== undefined && loaded !== null ? { branches: loaded.branches } : {}),
      });
      if (controller.signal.aborted) return;
      setLoaded({ ...result, rateLimit: gh.rateLimit });
      setBranch(result.ref);
      if (ref === undefined) {
        setSubdir(cleanSubdir(result.subdir));
        setName(suggestProjectName(workspace.projects.list(), result.repo.repo));
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(errorText(e));
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  };

  const onLoad = (event: FormEvent) => {
    event.preventDefault();
    if (loading || importing || savedBlocked) return;
    const target = parseRepoInput(input);
    if (target === null) {
      setError("Enter a repository as owner/repo or a github.com link.");
      return;
    }
    setParsed(target);
    setLoaded(null);
    void load(target);
  };

  const onImport = async () => {
    if (loaded === null || plan.plan === null || importing || savedBlocked) return;
    if (name.trim() === "") {
      setError("Enter a project name.");
      return;
    }
    if (projectNameTaken(workspace.projects.list(), name)) {
      setError("A project with that name already exists.");
      return;
    }
    const controller = begin();
    setError(null);
    setProgress({ done: 0, total: plan.plan.totals.files });
    try {
      const result = await importRepository(workspace, {
        plan: plan.plan,
        ref: loaded.ref,
        projectName: name.trim(),
        ...credentials(),
        signal: controller.signal,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      if (controller.signal.aborted) {
        // Cancelled (or closed) after the last step finished: honour it and remove the new project.
        await workspace.projects.discard(result.project.id).catch(() => undefined);
        setProgress(null);
        return;
      }
      if (!usingSaved && saveToVault && token.trim() !== "" && vault !== null) {
        try {
          await vault.add({ label: saveLabel.trim() || "GitHub token", kind: "github-token", allowedOrigin: GITHUB_TOKEN_ORIGIN, secret: token });
          notificationActions.push(store, "info", "Token saved to the credential vault.");
        } catch (e) {
          notificationActions.push(store, "error", `The token was not saved. ${vaultErrorMessage(e)}`);
        }
      }
      const opened = await openProject({ store, workspace }, result.project.id);
      if (opened !== null) notificationActions.push(store, "error", opened);
      const skipped = result.skipped.length;
      notificationActions.push(
        store,
        "info",
        `Imported ${result.importedCount} ${result.importedCount === 1 ? "file" : "files"} from ${loaded.repo.owner}/${loaded.repo.repo}` +
          (skipped > 0 ? `; ${skipped} skipped.` : "."),
      );
      close();
    } catch (e) {
      if (controller.signal.aborted && e instanceof GitHubError && e.kind === "aborted") {
        // Cancelled by the user: the service already removed the half-made project.
        setError(null);
      } else if (!controller.signal.aborted) {
        setError(errorText(e));
      }
      setProgress(null);
    }
  };

  const onCancelImport = () => abortRef.current?.abort();
  const switchBranch = () => {
    if (parsed !== null && branch.trim() !== "" && branch.trim() !== loaded?.ref) void load(parsed, branch.trim());
  };
  const rate = loaded?.rateLimit ?? null;
  const skipped = plan.plan?.skipped ?? [];

  return (
    <div className={styles.overlay}>
      <div className={styles.scrim} data-testid="project-dialog-scrim" aria-hidden="true" onClick={importing ? undefined : close} />
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={`${styles.dialog} ${styles.wide}`}>
        <h2 id={titleId} className={styles.title}>
          Import from GitHub
        </h2>
        {!online && (
          <p role="alert" className={styles.error}>
            You are offline. Importing needs a connection to GitHub.
          </p>
        )}
        <div className={styles.scroll} data-scroll-container>
          <form onSubmit={onLoad} className={extra.row}>
            <label className={`${styles.label} ${extra.grow}`}>
              Repository
              <input
                ref={inputRef}
                className={styles.input}
                type="text"
                inputMode="url"
                placeholder="owner/repo or https://github.com/owner/repo"
                value={input}
                disabled={importing}
                autoCapitalize="off"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                enterKeyHint="go"
                onChange={(e) => setInput(e.target.value)}
              />
            </label>
            <button type="submit" className={`${styles.button} ${styles.primary} ${extra.inline}`} disabled={!online || loading || importing || savedBlocked || input.trim() === ""}>
              {loading && loaded === null ? null : <Search size={16} aria-hidden="true" />}
              {loading && loaded === null ? "Loading…" : "Load"}
            </button>
          </form>
          {vault !== null && (
            <section className={extra.vaultPanel} aria-label="Credential vault">
              {unlocked && savedTokens.length > 0 && (
                <label className={styles.label}>
                  Saved token
                  <select className={styles.input} value={savedId} disabled={importing} onChange={(e) => setSavedId(e.target.value)}>
                    <option value="">Don&rsquo;t use a saved token</option>
                    {savedTokens.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {savedBlocked && (
                <p role="alert" className={styles.error}>
                  The credential vault is locked. Unlock it to use the saved token, or choose no saved token.
                </p>
              )}
              {vaultSnapshot.status === "locked" && vaultForm === null && (
                <div className={extra.row}>
                  <button type="button" className={`${styles.button} ${extra.inline}`} disabled={importing} onClick={() => setVaultForm("unlock")}>
                    <KeyRound size={16} aria-hidden="true" />
                    Use saved token
                  </button>
                  {savedBlocked && (
                    <button type="button" className={`${styles.button} ${extra.inline}`} onClick={() => setSavedId("")}>
                      Don&rsquo;t use it
                    </button>
                  )}
                </div>
              )}
              {vaultSnapshot.status === "absent" && vaultForm === null && (
                <button type="button" className={`${styles.button} ${extra.inline}`} disabled={importing} onClick={() => setVaultForm("create")}>
                  <KeyRound size={16} aria-hidden="true" />
                  Create a vault to save tokens
                </button>
              )}
              {vaultForm === "unlock" && vaultSnapshot.status === "locked" && (
                <VaultUnlockForm onDone={() => setVaultForm(null)} onCancel={() => setVaultForm(null)} />
              )}
              {vaultForm === "create" && vaultSnapshot.status === "absent" && (
                <VaultCreateForm onDone={() => setVaultForm(null)} onCancel={() => setVaultForm(null)} />
              )}
            </section>
          )}
          <label className={`${styles.label} ${extra.field}`}>
            Access token (optional, for private repositories)
            <input
              className={styles.input}
              type="password"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={token}
              disabled={importing || usingSaved}
              onChange={(e) => setToken(e.target.value)}
            />
          </label>
          {unlocked && !usingSaved && token.trim() !== "" && (
            <div className={extra.field}>
              <label className={extra.checkRow}>
                <input type="checkbox" checked={saveToVault} disabled={importing} onChange={(e) => setSaveToVault(e.target.checked)} />
                Save this token to the vault after a successful import
              </label>
              {saveToVault && (
                <label className={`${styles.label} ${extra.field}`}>
                  Name for the saved token
                  <input
                    className={styles.input}
                    type="text"
                    maxLength={60}
                    value={saveLabel}
                    disabled={importing}
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    onChange={(e) => setSaveLabel(e.target.value)}
                  />
                </label>
              )}
            </div>
          )}
          <p className={extra.hint}>
            {usingSaved
              ? "The saved token is sent only to api.github.com, by the vault. It is never shown or copied out."
              : "Used only for this import and not saved unless you choose to save it to the credential vault. It is sent only to api.github.com."}{" "}
            Create a{" "}
            <a href={TOKEN_URL} target="_blank" rel="noopener noreferrer">
              fine-grained token
            </a>{" "}
            with <b>Contents: read-only</b> on the repository.
          </p>

          {loaded !== null && (
            <>
              <p className={extra.summary} data-testid="github-repo-summary">
                <b>
                  {loaded.repo.owner}/{loaded.repo.repo}
                </b>{" "}
                · {loaded.repo.private ? "private" : "public"} · default branch {loaded.repo.defaultBranch}
                {rate !== null && (
                  <>
                    {" "}
                    · {rate.remaining} of {rate.limit} GitHub requests left (resets {formatResetTime(rate.resetAt)})
                  </>
                )}
              </p>
              <div className={extra.row}>
                <label className={`${styles.label} ${extra.grow}`}>
                  Branch or tag
                  <input
                    className={styles.input}
                    type="text"
                    list="gh-branches"
                    value={branch}
                    disabled={importing || loading}
                    autoCapitalize="off"
                    autoCorrect="off"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setBranch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        switchBranch();
                      }
                    }}
                  />
                  <datalist id="gh-branches">
                    {loaded.branches.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </label>
                <button
                  type="button"
                  className={`${styles.button} ${extra.inline}`}
                  disabled={importing || loading || branch.trim() === "" || branch.trim() === loaded.ref}
                  onClick={switchBranch}
                >
                  <GitBranch size={16} aria-hidden="true" />
                  Use branch
                </button>
              </div>
              <label className={`${styles.label} ${extra.field}`}>
                Subfolder (optional)
                <input
                  className={styles.input}
                  type="text"
                  list="gh-folders"
                  value={subdir}
                  disabled={importing}
                  placeholder="whole repository"
                  autoCapitalize="off"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => setSubdir(e.target.value)}
                />
                <datalist id="gh-folders">
                  {folders.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </label>
              <label className={`${styles.label} ${extra.field}`}>
                Project name
                <input
                  className={styles.input}
                  type="text"
                  value={name}
                  disabled={importing}
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(e) => {
                    setName(e.target.value);
                    setError(null);
                  }}
                />
              </label>
              {plan.plan !== null && (
                <div className={extra.preview} data-testid="github-preview">
                  <p>
                    {plan.plan.totals.files} {plan.plan.totals.files === 1 ? "file" : "files"} will be imported, {skipped.length} skipped.
                  </p>
                  {skipped.length > 0 && (
                    <details>
                      <summary className={extra.summaryButton}>Why were files skipped?</summary>
                      <ul className={extra.skipList}>
                        {skipped.slice(0, MAX_SHOWN).map((s) => (
                          <li key={s.name}>
                            <code>{s.name}</code>: {s.reason}
                          </li>
                        ))}
                        {skipped.length > MAX_SHOWN && <li>…and {skipped.length - MAX_SHOWN} more.</li>}
                      </ul>
                    </details>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        {(error ?? plan.problem) !== null && (
          <p id={errorId} role="alert" className={styles.error}>
            {error ?? plan.problem}
          </p>
        )}
        {importing && progress !== null && (
          <div className={extra.progress}>
            <progress max={Math.max(progress.total, 1)} value={progress.done} aria-label="Import progress" />
            <span role="status">
              Downloading {progress.done} of {progress.total} files…
            </span>
          </div>
        )}
        <div className={styles.actions}>
          {importing ? (
            <button type="button" className={styles.button} onClick={onCancelImport}>
              <X size={16} aria-hidden="true" />
              Cancel import
            </button>
          ) : (
            <button type="button" className={styles.button} onClick={close}>
              <X size={16} aria-hidden="true" />
              Close
            </button>
          )}
          <button
            type="button"
            className={`${styles.button} ${styles.primary}`}
            disabled={!online || loaded === null || plan.plan === null || plan.plan.totals.files === 0 || importing || loading || savedBlocked}
            onClick={() => void onImport()}
          >
            <Download size={16} aria-hidden="true" />
            Import
          </button>
        </div>
      </div>
    </div>
  );
}
