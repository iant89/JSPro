import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, X } from "lucide-react";
import { explorerActions } from "../../app/appStore";
import { submitNamePrompt } from "../../app/fileCommands";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import styles from "./NamePromptDialog.module.css";

/** Name entry for New File, New Folder and Rename. Mounted once; renders while a prompt is pending. */
export function NamePromptDialog() {
  const prompt = useStoreSelector((s) => s.explorer.namePrompt);
  return prompt === null ? null : <NamePromptContent />;
}

function NamePromptContent() {
  const { store, workspace } = useAppServices();
  const prompt = useStoreSelector((s) => s.explorer.namePrompt)!;
  const initial = prompt.mode === "rename" ? (workspace.files.getNode(prompt.nodeId)?.name ?? "") : "";
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const errorId = useId();

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const input = inputRef.current;
    if (input !== null) {
      input.focus({ preventScroll: true });
      // Rename selects the base name so typing replaces it and keeps the extension.
      const dot = initial.lastIndexOf(".");
      input.setSelectionRange(0, dot > 0 ? dot : initial.length);
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        explorerActions.setNamePrompt(store, null);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener !== null && opener.isConnected) opener.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);

  const title = prompt.mode === "new-file" ? "New File" : prompt.mode === "new-folder" ? "New Folder" : "Rename";
  const action = prompt.mode === "rename" ? "Rename" : "Create";

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const message = await submitNamePrompt({ store, workspace }, prompt, name);
    // On success the prompt was cleared and this component unmounts.
    setBusy(false);
    if (message !== null) setError(message);
  };

  return (
    <div className={styles.overlay}>
      <div className={styles.scrim} data-testid="name-prompt-scrim" aria-hidden="true" onClick={() => explorerActions.setNamePrompt(store, null)} />
      <form role="dialog" aria-modal="true" aria-labelledby={titleId} className={styles.dialog} onSubmit={onSubmit}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        <input
          ref={inputRef}
          className={styles.input}
          type="text"
          aria-label={prompt.mode === "new-file" ? "File name" : prompt.mode === "new-folder" ? "Folder name" : "New name"}
          aria-invalid={error !== null}
          aria-describedby={error !== null ? errorId : undefined}
          value={name}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          placeholder={prompt.mode === "new-file" ? "example.ts" : prompt.mode === "new-folder" ? "folder" : undefined}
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
        <div className={styles.actions}>
          <button type="button" className={styles.button} onClick={() => explorerActions.setNamePrompt(store, null)}>
            <X size={16} aria-hidden="true" />
            Cancel
          </button>
          <button type="submit" className={`${styles.button} ${styles.primary}`} disabled={busy}>
            <Check size={16} aria-hidden="true" />
            {action}
          </button>
        </div>
      </form>
    </div>
  );
}
