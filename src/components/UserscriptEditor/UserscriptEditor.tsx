import { Check, Plus, RefreshCw, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { notificationActions, userscriptActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import {
  blockText,
  createMetadataBlock,
  findMetadataProblem,
  parseUserscript,
} from "../../services/export/userscriptMetadata";
import type { FileId } from "../../types/ids";
import type { UserscriptMetadata } from "../../types";
import { ConfirmDialog } from "../Dialogs/ConfirmDialog";
import { getEditorSession } from "../Editor/editorSessionRegistry";
import { detectLineSeparator } from "../Editor/lineSeparator";
import {
  directivesFromForm,
  formFromDirectives,
  formProblem,
  formSnapshot,
  LIST_KEYS,
  newRow,
  RUN_AT_VALUES,
  type FormState,
  type ListKey,
  type SingleKey,
} from "./model";
import styles from "./UserscriptEditor.module.css";

/** Commands the action row offers, in order. Ids that are not registered are skipped (no fake buttons). */
export const ACTION_COMMAND_IDS = [
  "userscript.exportJs",
  "userscript.exportUserJs",
  "userscript.exportWithoutMetadata",
  "userscript.openInNewTab",
  "userscript.copySource",
  "file.exportProjectZip",
] as const;

const BOM = "﻿";

const LIST_LABELS: Record<ListKey, { title: string; noun: string }> = {
  match: { title: "Match (@match)", noun: "match" },
  include: { title: "Include (@include)", noun: "include" },
  exclude: { title: "Exclude (@exclude)", noun: "exclude" },
  grant: { title: "Grant (@grant)", noun: "grant" },
  require: { title: "Require (@require)", noun: "require" },
  resource: { title: "Resource (@resource)", noun: "resource" },
};

/** What the form was built from: the file text, its block (or why there is none) and the form. */
interface Baseline {
  source: string;
  /** Exact block text in the file, or null when there is no usable block. */
  block: string | null;
  meta: UserscriptMetadata | null;
  problem: { line: number } | null;
  form: FormState;
  snapshot: string;
}

function makeBaseline(source: string): Baseline {
  const meta = parseUserscript(source);
  const problem = meta === null ? findMetadataProblem(source) : null;
  const form = formFromDirectives(meta?.directives ?? []);
  return {
    source,
    block: meta === null ? null : source.slice(meta.blockStart, meta.blockEnd),
    meta,
    problem: problem === null ? null : { line: problem.line },
    form,
    snapshot: formSnapshot(form),
  };
}

/** The Userscript Editor for one file: a full-screen panel on mobile, a right slide-over on desktop. */
export function UserscriptEditor({ fileId }: { fileId: FileId }) {
  const { store, commands, workspace } = useAppServices();
  const mobile = useStoreSelector((s) => s.ui.mobileLayout);
  const nodes = useStoreSelector((s) => s.projects.nodes);
  const openFileIds = useStoreSelector((s) => s.workspace.openFileIds);
  const activeFileId = useStoreSelector((s) => s.workspace.activeFileId);
  // The action row's enabled states depend on these.
  useStoreSelector((s) => s.projects.nodes);

  const readSource = () => workspace.files.get(fileId)?.content ?? "";
  const [baseline, setBaseline] = useState<Baseline>(() => makeBaseline(readSource()));
  const [form, setForm] = useState<FormState>(baseline.form);
  const [drifted, setDrifted] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [lastAdded, setLastAdded] = useState<number | null>(null);
  const initialName = useRef(workspace.files.get(fileId)?.name ?? "");
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  const node = nodes.find((n) => n.id === fileId);
  const dirty = formSnapshot(form) !== baseline.snapshot;
  const session = getEditorSession();

  // Why Apply cannot work right now, in the user's terms.
  let unavailable: string | null = null;
  if (node === undefined || node.kind !== "file") unavailable = "This file was deleted, so there is nothing to edit.";
  else if (node.name !== initialName.current) unavailable = `This file was renamed to "${node.name}". Close this editor and open it again.`;
  else if (!openFileIds.includes(fileId)) unavailable = "This file's tab was closed. Reopen the file, then open the Userscript Editor again.";
  else if (activeFileId !== fileId || session === null || session.activeFileId !== fileId) {
    unavailable = `"${initialName.current}" is not the active tab. Switch back to it to apply changes.`;
  }

  const problem = formProblem(form);
  const directives = useMemo(() => directivesFromForm(baseline.meta?.directives ?? [], form), [baseline, form]);
  const preview = baseline.meta === null ? "" : blockText(baseline.source, directives);
  const canApply = baseline.meta !== null && unavailable === null && problem === null && !drifted && dirty;

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      if (opener !== null && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  const close = () => userscriptActions.close(store);
  const requestClose = () => {
    if (dirty) setConfirmDiscard(true);
    else close();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      requestClose();
    }
  };

  const reload = (source = readSource()) => {
    const next = makeBaseline(source);
    setBaseline(next);
    setForm(next.form);
    setDrifted(false);
  };

  const apply = () => {
    const current = readSource();
    const meta = parseUserscript(current);
    const block = meta === null ? null : current.slice(meta.blockStart, meta.blockEnd);
    if (meta === null || block !== baseline.block) {
      setDrifted(true);
      return;
    }
    const live = getEditorSession();
    if (live === null) return;
    // The first line carries the BOM in the editor document; the block text does not.
    const bom = meta.startLine === 0 && current.startsWith(BOM) ? BOM : "";
    const ok = live.replaceLines(fileId, meta.startLine, meta.endLine, bom + blockText(current, directives), bom + block);
    if (!ok) {
      notificationActions.push(store, "error", "Couldn't apply the metadata: the editor text no longer matches the file. Reload the form and try again.");
      setDrifted(true);
      return;
    }
    reload();
    notificationActions.push(store, "info", "Userscript metadata updated. Undo in the editor to revert it.");
  };

  const addBlock = () => {
    const current = readSource();
    const live = getEditorSession();
    if (live === null || parseUserscript(current) !== null || findMetadataProblem(current) !== null) return;
    const eol = detectLineSeparator(current);
    const bom = current.startsWith(BOM) ? BOM : "";
    const firstLineEnd = current.search(/\r\n|\n|\r/);
    const firstLine = (firstLineEnd === -1 ? current : current.slice(0, firstLineEnd)).slice(bom.length);
    const base = initialName.current.replace(/\.user\.js$/i, "").replace(/\.[^.]*$/, "");
    const text = bom + createMetadataBlock({ name: base }, eol) + eol + firstLine;
    const expected = bom + firstLine;
    if (!live.replaceLines(fileId, 0, 0, text, expected)) {
      notificationActions.push(store, "error", "Couldn't add the metadata block. Switch to the file's tab and try again.");
      return;
    }
    reload();
    notificationActions.push(store, "info", "Added a userscript metadata block at the top of the file.");
  };

  const setSingle = (key: SingleKey, value: string) =>
    setForm((f) => ({ ...f, single: { ...f.single, [key]: { ...f.single[key], value } } }));
  const setRow = (key: ListKey, id: number, patch: { value?: string; url?: string }) =>
    setForm((f) => ({ ...f, lists: { ...f.lists, [key]: f.lists[key].map((r) => (r.id === id ? { ...r, ...patch } : r)) } }));
  const addRow = (key: ListKey) => {
    const row = newRow();
    setLastAdded(row.id);
    setForm((f) => ({ ...f, lists: { ...f.lists, [key]: [...f.lists[key], row] } }));
  };
  const removeRow = (key: ListKey, id: number) =>
    setForm((f) => ({ ...f, lists: { ...f.lists, [key]: f.lists[key].filter((r) => r.id !== id) } }));

  const runAtValue = form.single["run-at"].value;
  const runAtKnown = runAtValue === "" || (RUN_AT_VALUES as readonly string[]).includes(runAtValue);
  const others = baseline.meta === null ? [] : form.other.map((i) => baseline.meta!.directives[i]!);

  const actionIds = ACTION_COMMAND_IDS.filter((id) => commands.get(id) !== undefined);

  return (
    <div className={styles.root} data-layout={mobile ? "mobile" : "desktop"} onKeyDown={onKeyDown}>
      <div className={styles.scrim} data-testid="userscript-scrim" aria-hidden="true" onClick={requestClose} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={styles.panel}>
        <header className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            USERSCRIPT EDITOR
          </h2>
          <span className={styles.fileName}>{initialName.current}</span>
          <button type="button" className={styles.iconButton} aria-label="Close Userscript Editor" onClick={requestClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className={styles.body} data-scroll-container>
          {unavailable !== null && (
            <p className={styles.alert} role="alert">
              {unavailable}
            </p>
          )}
          {drifted && (
            <div className={styles.alert} role="alert">
              <p>The metadata block in the file changed since this form was loaded, so nothing was applied.</p>
              <button type="button" className={styles.action} onClick={() => reload()}>
                <RefreshCw size={16} aria-hidden="true" />
                Reload from file
              </button>
            </div>
          )}

          {baseline.problem !== null ? (
            <p className={styles.alert} role="alert">
              The metadata block opened on line {baseline.problem.line + 1} (// ==UserScript==) is never closed. Add a // ==/UserScript== line in
              the editor to fix it, then reopen this editor.
            </p>
          ) : baseline.meta === null ? (
            <section className={styles.group} aria-label="No metadata block">
              <p className={styles.hint}>This file has no userscript metadata block yet.</p>
              <button type="button" className={styles.primary} disabled={unavailable !== null} onClick={addBlock}>
                <Plus size={16} aria-hidden="true" />
                Add metadata block
              </button>
            </section>
          ) : (
            <>
              <section className={styles.group} aria-label="Basics">
                <TextField label="Name" value={form.single.name.value} onChange={(v) => setSingle("name", v)} />
                <TextField label="Namespace" value={form.single.namespace.value} onChange={(v) => setSingle("namespace", v)} />
                <TextField label="Version" value={form.single.version.value} onChange={(v) => setSingle("version", v)} />
                <TextField label="Description" value={form.single.description.value} onChange={(v) => setSingle("description", v)} />
                <RunAtField value={runAtValue} known={runAtKnown} onChange={(v) => setSingle("run-at", v)} />
              </section>

              {LIST_KEYS.map((key) => (
                <section key={key} className={styles.group} aria-label={LIST_LABELS[key].title}>
                  <h3 className={styles.groupTitle}>{LIST_LABELS[key].title}</h3>
                  {form.lists[key].map((row, index) => {
                    const label = `${LIST_LABELS[key].noun} ${index + 1}`;
                    return (
                      <div key={row.id} className={styles.listRow}>
                        <div className={key === "resource" ? styles.resourceInputs : styles.single}>
                          <input
                            className={styles.input}
                            aria-label={key === "resource" ? `Resource name ${index + 1}` : `Value of ${label}`}
                            placeholder={key === "resource" ? "name" : undefined}
                            value={row.value}
                            autoFocus={row.id === lastAdded}
                            autoCapitalize="off"
                            autoComplete="off"
                            spellCheck={false}
                            onChange={(e) => setRow(key, row.id, { value: e.target.value })}
                          />
                          {key === "resource" && (
                            <input
                              className={styles.input}
                              aria-label={`Resource URL ${index + 1}`}
                              placeholder="https://…"
                              inputMode="url"
                              value={row.url}
                              autoCapitalize="off"
                              autoComplete="off"
                              spellCheck={false}
                              onChange={(e) => setRow(key, row.id, { url: e.target.value })}
                            />
                          )}
                        </div>
                        <button type="button" className={styles.iconButton} aria-label={`Remove ${label}`} onClick={() => removeRow(key, row.id)}>
                          <X size={18} aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                  <button type="button" className={styles.action} onClick={() => addRow(key)}>
                    <Plus size={16} aria-hidden="true" /> Add {LIST_LABELS[key].noun}
                  </button>
                </section>
              ))}

              {others.length > 0 && (
                <section className={styles.group} aria-label="Other directives">
                  <h3 className={styles.groupTitle}>Other directives (kept as is)</h3>
                  <ul className={styles.otherList}>
                    {others.map((d, i) => (
                      <li key={`${d.key}-${i}`} className={styles.otherItem}>
                        <code>
                          @{d.key}
                          {d.value === "" ? "" : ` ${d.value}`}
                        </code>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className={styles.group} aria-label="Preview">
                <h3 className={styles.groupTitle}>Preview</h3>
                <pre className={styles.preview} tabIndex={0} aria-label="Metadata block preview" data-scroll-container>
                  {preview}
                </pre>
              </section>
            </>
          )}

          {actionIds.length > 0 && (
            <section className={styles.group} aria-label="Export">
              <h3 className={styles.groupTitle}>Export</h3>
              {unavailable !== null && <p className={styles.hint}>Export actions use the active tab, which is not this file.</p>}
              <div className={styles.actions}>
                {actionIds.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={styles.action}
                    disabled={unavailable !== null || !commands.isEnabled(id)}
                    title={commands.isEnabled(id) ? undefined : "Not available for the current file"}
                    onClick={() => void commands.execute(id)}
                  >
                    {commands.titleOf(id)}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>

        <footer className={styles.footer}>
          {problem !== null && (
            <p className={styles.hint} role="status">
              {problem}
            </p>
          )}
          <div className={styles.footerButtons}>
            <button type="button" className={styles.action} onClick={requestClose}>
              <X size={16} aria-hidden="true" />
              {dirty ? "Cancel" : "Close"}
            </button>
            {baseline.meta !== null && (
              <button type="button" className={styles.primary} disabled={!canApply} onClick={apply}>
                <Check size={16} aria-hidden="true" />
                Apply
              </button>
            )}
          </div>
        </footer>
      </div>
      {confirmDiscard && (
        <ConfirmDialog
          title="Discard changes?"
          message="The edits in this form haven't been applied to the file. Closing now loses them."
          actions={[{ id: "discard", label: "Discard", tone: "danger" }]}
          onChoose={() => {
            setConfirmDiscard(false);
            close();
          }}
          onCancel={() => setConfirmDiscard(false)}
        />
      )}
    </div>
  );
}

function TextField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <input
        id={id}
        className={styles.input}
        value={value}
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function RunAtField({ value, known, onChange }: { value: string; known: boolean; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        Run at
      </label>
      <select id={id} className={styles.input} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not set</option>
        {!known && <option value={value}>{value} (custom)</option>}
        {RUN_AT_VALUES.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
    </div>
  );
}
