import { Check, FolderPlus, MoreHorizontal, Pencil, Trash2, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { projectDialogActions } from "../../app/appStore";
import { openProject, renameProject } from "../../app/projectCommands";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import type { ProjectId } from "../../types/ids";
import type { Project } from "../../types/project";
import { useDialogChrome } from "./useDialogChrome";
import styles from "./Projects.module.css";

function sourceLine(project: Project): string | null {
  const s = project.source;
  return s === undefined ? null : `From ${s.owner}/${s.repo}@${s.ref}`;
}

/** Project list: tap to open, ⋯ for Rename and Delete. */
export function ProjectSwitcher() {
  const { store, workspace, commands } = useAppServices();
  const projects = useStoreSelector((s) => s.projects.list);
  const activeId = useStoreSelector((s) => s.workspace.activeProjectId);
  const [menuId, setMenuId] = useState<ProjectId | null>(null);
  const [renameId, setRenameId] = useState<ProjectId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const close = () => projectDialogActions.closeDialog(store);
  useDialogChrome(() => {
    if (menuId !== null) setMenuId(null);
    else if (renameId !== null) setRenameId(null);
    else close();
  });

  const open = async (id: ProjectId) => {
    const message = await openProject({ store, workspace }, id);
    if (message !== null) setError(message);
    else close();
  };

  return (
    <div className={styles.overlay}>
      <div className={styles.scrim} data-testid="project-dialog-scrim" aria-hidden="true" onClick={close} />
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={`${styles.dialog} ${styles.wide}`}>
        <h2 id={titleId} className={styles.title}>
          Projects
        </h2>
        {error !== null && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <ul className={`${styles.scroll} ${styles.list}`} aria-label="Projects" data-scroll-container>
          {projects.map((p) =>
            renameId === p.id ? (
              <li key={p.id} className={styles.listItem}>
                <RenameForm
                  project={p}
                  onDone={() => setRenameId(null)}
                  onSubmit={(name) => renameProject({ store, workspace }, p.id, name)}
                />
              </li>
            ) : (
              <li key={p.id} className={styles.listItem}>
                <button
                  type="button"
                  className={styles.projectMain}
                  aria-current={p.id === activeId ? "true" : undefined}
                  onClick={() => void open(p.id)}
                >
                  <span className={styles.projectName}>{p.name}</span>
                  {p.id === activeId && <span className={styles.badge}>Current</span>}
                  {sourceLine(p) !== null && <span className={styles.cardText}>{sourceLine(p)}</span>}
                </button>
                <button
                  type="button"
                  className={styles.more}
                  aria-label={`Actions for ${p.name}`}
                  aria-haspopup="menu"
                  aria-expanded={menuId === p.id}
                  onClick={() => setMenuId(menuId === p.id ? null : p.id)}
                >
                  <MoreHorizontal size={18} aria-hidden="true" />
                </button>
                {menuId === p.id && (
                  <div role="menu" aria-label={`Actions for ${p.name}`} className={styles.rowMenu}>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      onClick={() => {
                        setMenuId(null);
                        setRenameId(p.id);
                      }}
                    >
                      <Pencil size={16} aria-hidden="true" />
                      Rename
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={`${styles.menuItem} ${styles.danger}`}
                      onClick={() => {
                        setMenuId(null);
                        void commands.execute("project.delete", { projectId: p.id });
                      }}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                      Delete
                    </button>
                  </div>
                )}
              </li>
            ),
          )}
        </ul>
        <div className={styles.actions}>
          {commands.isEnabled("project.new") && (
            <button type="button" className={styles.button} onClick={() => projectDialogActions.openDialog(store, "new-project")}>
              <FolderPlus size={16} aria-hidden="true" />
              New Project…
            </button>
          )}
          <button type="button" className={`${styles.button} ${styles.primary}`} onClick={close}>
            <X size={16} aria-hidden="true" />
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function RenameForm({
  project,
  onDone,
  onSubmit,
}: {
  project: Project;
  onDone: () => void;
  onSubmit: (name: string) => Promise<string | null>;
}) {
  const [name, setName] = useState(project.name);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    ref.current?.select();
  }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const message = await onSubmit(name);
    if (message !== null) setError(message);
    else onDone();
  };
  return (
    <form className={styles.renameForm} onSubmit={submit}>
      <input
        ref={ref}
        className={styles.input}
        type="text"
        aria-label="Project name"
        value={name}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(e) => {
          setName(e.target.value);
          setError(null);
        }}
      />
      {error !== null && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <div className={styles.actions}>
        <button type="button" className={styles.button} onClick={onDone}>
          <X size={16} aria-hidden="true" />
          Cancel
        </button>
        <button type="submit" className={`${styles.button} ${styles.primary}`}>
          <Check size={16} aria-hidden="true" />
          Rename
        </button>
      </div>
    </form>
  );
}
