import { useEffect, useMemo } from "react";
import { workspaceActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { CodeMirrorEditor } from "./CodeMirrorEditor";
import type { DocumentSource } from "./documents";
import styles from "./Editor.module.css";

interface Props {
  /** Defaults to the FileService cache. Tests may inject another source. */
  documents?: DocumentSource;
}

/** The editor area: a file switcher over the shared CodeMirror editor. */
export function EditorWorkspace({ documents }: Props) {
  const { store, workspace } = useAppServices();
  const source = documents ?? workspace.files;
  const ready = useStoreSelector((s) => s.projects.ready);
  const startupError = useStoreSelector((s) => s.projects.startupError);
  const activeProjectId = useStoreSelector((s) => s.workspace.activeProjectId);
  // Tab labels come from the source; re-render when files are renamed or removed.
  useStoreSelector((s) => s.projects.nodes);

  const openFileIds = useStoreSelector((s) => s.workspace.openFileIds);
  const activeFileId = useStoreSelector((s) => s.workspace.activeFileId);
  const tabSize = useStoreSelector((s) => s.settings.tabSize);
  const lineWrapping = useStoreSelector((s) => s.settings.lineWrapping);
  const fontFamily = useStoreSelector((s) => s.settings.editorFontFamily);
  const options = useMemo(() => ({ tabSize, lineWrapping, fontFamily }), [tabSize, lineWrapping, fontFamily]);

  // Until editor tabs (P3-04) land, open every file of the project when it becomes active.
  useEffect(() => {
    if (!ready || store.getState().workspace.openFileIds.length > 0) return;
    workspaceActions.openFiles(store, source.list().map((d) => d.id));
  }, [store, source, ready, activeProjectId]);

  return (
    <main className={styles.area} aria-label="Editor">
      <div className={styles.tabs} role="tablist" aria-label="Open files">
        {openFileIds.map((id) => {
          const doc = source.get(id);
          if (doc === undefined) return null;
          const selected = id === activeFileId;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={selected}
              className={styles.tab}
              onClick={() => workspaceActions.activate(store, id)}
            >
              {doc.name}
            </button>
          );
        })}
      </div>
      {activeFileId !== null && source.get(activeFileId) !== undefined ? (
        <CodeMirrorEditor documents={source} fileId={activeFileId} options={options} openFileIds={openFileIds} />
      ) : (
        <p className={styles.empty}>{startupError ?? "No file open."}</p>
      )}
    </main>
  );
}
