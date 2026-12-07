import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { FilePlus, X } from "lucide-react";
import { projectDialogActions } from "../../app/appStore";
import { submitNewFile } from "../../app/fileCommands";
import { useAppServices } from "../../app/StoreContext";
import { FILE_TEMPLATES, type FileTemplate, type FileTemplateGroup } from "../../services/templates";
import styles from "./NewFileDialog.module.css";

const GROUPS: readonly FileTemplateGroup[] = ["Scripts", "Web", "Data", "Userscripts"];
const BLANK_ID = "blank";
const DEFAULT_BASE = "untitled";

/** Longest known template suffix the name ends with (`.user.js` beats `.js`), else the last dot. */
function splitName(name: string): { base: string; ext: string } {
  const lower = name.toLowerCase();
  let known = "";
  for (const t of FILE_TEMPLATES) {
    if (t.extension !== "" && lower.endsWith(t.extension.toLowerCase()) && t.extension.length > known.length) known = t.extension;
  }
  if (known !== "") return { base: name.slice(0, name.length - known.length), ext: name.slice(name.length - known.length) };
  const dot = name.lastIndexOf(".");
  return dot > 0 ? { base: name.slice(0, dot), ext: name.slice(dot) } : { base: name, ext: "" };
}

/**
 * Templates that fit the typed extension: Blank, plus those whose suffix the name already ends with
 * (`app.test.ts` → `.ts`, `a.user.js` → `.user.js` and `.js`) or that the typed extension is the start
 * of (`a.t` → `.ts`, `.tsx`). No extension yet: all of them.
 */
function templatesForName(name: string): FileTemplate[] {
  const { ext } = splitName(name.trim());
  if (ext === "" || ext === ".") return [...FILE_TEMPLATES];
  const lower = name.trim().toLowerCase();
  const typed = ext.toLowerCase();
  return FILE_TEMPLATES.filter((t) => {
    const suffix = t.extension.toLowerCase();
    return suffix === "" || lower.endsWith(suffix) || suffix.startsWith(typed);
  });
}

/** New File chooser (P6B-05). Mounted lazily; renders while `projectDialogs.newFileOpen` is set. */
export function NewFileDialog() {
  const { store, workspace } = useAppServices();
  const parentId = store.getState().projectDialogs.newFileParentId;
  const [name, setName] = useState("");
  const [selectedId, setSelectedId] = useState(BLANK_ID);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const caretRef = useRef<number | null>(null);
  const titleId = useId();
  const errorId = useId();

  const visible = useMemo(() => templatesForName(name), [name]);
  // A selection that the typed extension filtered out falls back to Blank.
  const effectiveId = visible.some((t) => t.id === selectedId) ? selectedId : BLANK_ID;
  const close = () => projectDialogActions.closeNewFile(store);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    inputRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        projectDialogActions.closeNewFile(store);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener !== null && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [store]);

  // Restore the caret after a template rewrote the name.
  useLayoutEffect(() => {
    const caret = caretRef.current;
    if (caret !== null && inputRef.current !== null) {
      inputRef.current.setSelectionRange(caret, caret);
      caretRef.current = null;
    }
  }, [name]);

  const choose = (template: FileTemplate) => {
    setSelectedId(template.id);
    setError(null);
    if (template.extension === "") return;
    const { base } = splitName(name.trim());
    const nextBase = base === "" ? DEFAULT_BASE : base;
    const caret = Math.min(inputRef.current?.selectionStart ?? nextBase.length, nextBase.length);
    caretRef.current = caret;
    setName(nextBase + template.extension);
    inputRef.current?.focus({ preventScroll: true });
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const template = visible.find((t) => t.id === effectiveId) ?? FILE_TEMPLATES[0]!;
    const trimmed = name.trim();
    setBusy(true);
    const message = await submitNewFile({ store, workspace }, parentId, name, template.content(splitName(trimmed).base));
    // On success the chooser was closed and this component unmounts.
    setBusy(false);
    if (message !== null) setError(message);
  };

  return (
    <div className={styles.overlay}>
      <div className={styles.scrim} data-testid="new-file-scrim" aria-hidden="true" onClick={close} />
      <form role="dialog" aria-modal="true" aria-labelledby={titleId} className={styles.dialog} onSubmit={onSubmit}>
        <h2 id={titleId} className={styles.title}>
          New File
        </h2>
        <input
          ref={inputRef}
          className={styles.input}
          type="text"
          aria-label="File name"
          aria-invalid={error !== null}
          aria-describedby={error !== null ? errorId : undefined}
          value={name}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          placeholder="example.ts"
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
        />
        {error !== null && (
          <p id={errorId} role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <div className={styles.templates} role="radiogroup" aria-label="Template">
          {GROUPS.map((group) => {
            const items = visible.filter((t) => t.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group} role="group" aria-label={group} className={styles.group}>
                <h3 className={styles.groupTitle}>{group}</h3>
                {items.map((t) => (
                  <label key={t.id} className={`${styles.option} ${t.id === effectiveId ? styles.selected : ""}`}>
                    <input
                      type="radio"
                      name="file-template"
                      className={styles.radio}
                      checked={t.id === effectiveId}
                      onChange={() => choose(t)}
                    />
                    <span className={styles.optionText}>
                      <span className={styles.optionTitle}>{t.title}</span>
                      <span className={styles.optionDesc}>
                        {t.extension !== "" && <code>{t.extension}</code>} {t.description}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            );
          })}
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.button} onClick={close}>
            <X size={16} aria-hidden="true" />
            Cancel
          </button>
          <button type="submit" className={`${styles.button} ${styles.primary}`} disabled={busy}>
            <FilePlus size={16} aria-hidden="true" />
            Create
          </button>
        </div>
      </form>
    </div>
  );
}
