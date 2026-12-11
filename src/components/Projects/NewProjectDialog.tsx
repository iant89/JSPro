import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { FolderPlus, X } from "lucide-react";
import { projectDialogActions } from "../../app/appStore";
import { createProjectFromTemplate, suggestProjectName } from "../../app/projectCommands";
import { useAppServices } from "../../app/StoreContext";
import { useRovingFocus } from "../../hooks/useRovingFocus";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { PROJECT_TEMPLATES } from "../../services/templates/projectTemplates";
import { useDialogChrome } from "./useDialogChrome";
import styles from "./Projects.module.css";

/** New Project wizard: a name and a template card. Create builds the project, opens it and its entry file. */
export function NewProjectDialog() {
  const { store, workspace, commands } = useAppServices();
  const projects = useStoreSelector((s) => s.projects.list);
  const [name, setName] = useState(() => suggestProjectName(workspace.projects.list()));
  const [templateId, setTemplateId] = useState("starter");
  const roving = useRovingFocus(
    PROJECT_TEMPLATES.length,
    PROJECT_TEMPLATES.findIndex((t) => t.id === templateId),
    (i) => {
      const next = PROJECT_TEMPLATES[i];
      if (next !== undefined) setTemplateId(next.id);
    },
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const errorId = useId();
  const close = () => projectDialogActions.closeDialog(store);
  useDialogChrome(close);

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.select();
  }, []);

  const importAvailable = commands.get("project.importGitHub") !== undefined;
  const importEnabled = importAvailable && commands.isEnabled("project.importGitHub");

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const template = PROJECT_TEMPLATES.find((t) => t.id === templateId);
    if (template === undefined) return;
    if (name.trim().length === 0) {
      setError("Enter a project name.");
      return;
    }
    setBusy(true);
    const message = await createProjectFromTemplate({ store, workspace }, name, template);
    setBusy(false);
    if (message !== null) setError(message);
    else close();
  };

  void projects; // re-render when the project list changes so a taken name is re-checked on submit

  return (
    <div className={styles.overlay}>
      <div className={styles.scrim} data-testid="project-dialog-scrim" aria-hidden="true" onClick={close} />
      <form role="dialog" aria-modal="true" aria-labelledby={titleId} className={`${styles.dialog} ${styles.wide}`} onSubmit={onSubmit}>
        <h2 id={titleId} className={styles.title}>
          New Project
        </h2>
        <label className={styles.label}>
          Project name
          <input
            ref={inputRef}
            className={styles.input}
            type="text"
            aria-invalid={error !== null}
            aria-describedby={error !== null ? errorId : undefined}
            value={name}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
        </label>
        {error !== null && (
          <p id={errorId} role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <div className={styles.scroll} data-scroll-container>
          <div role="radiogroup" aria-label="Template" className={styles.cards}>
            {PROJECT_TEMPLATES.map((t, index) => (
              <button
                key={t.id}
                ref={roving.register(index)}
                type="button"
                role="radio"
                aria-checked={templateId === t.id}
                tabIndex={roving.tabIndex(index)}
                onKeyDown={(e) => roving.onKeyDown(e, index)}
                className={`${styles.card} ${templateId === t.id ? styles.cardSelected : ""}`}
                onClick={() => setTemplateId(t.id)}
              >
                <span className={styles.cardTitle}>{t.title}</span>
                <span className={styles.cardText}>{t.description}</span>
              </button>
            ))}
          </div>
          {importAvailable && (
            <button
              type="button"
              className={`${styles.card} ${styles.importCard}`}
              disabled={!importEnabled}
              onClick={() => void commands.execute("project.importGitHub")}
            >
              <span className={styles.cardTitle}>
                From GitHub repository
              </span>
              <span className={styles.cardText}>
                {importEnabled ? "Import a repository as a new project." : "Not available while offline."}
              </span>
            </button>
          )}
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.button} onClick={close}>
            <X size={16} aria-hidden="true" />
            Cancel
          </button>
          <button type="submit" className={`${styles.button} ${styles.primary}`} disabled={busy}>
            <FolderPlus size={16} aria-hidden="true" />
            Create
          </button>
        </div>
      </form>
    </div>
  );
}
