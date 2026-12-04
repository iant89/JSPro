import { useEffect, useMemo, useState } from "react";
import { workspaceActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { CodeMirrorEditor } from "./CodeMirrorEditor";
import { createInMemoryDocuments, SCRATCH_DOCUMENTS, type DocumentSource } from "./documents";
import styles from "./Editor.module.css";

interface Props {
  /** Defaults to in-memory scratch documents until the file service (P3-02) exists. */
  documents?: DocumentSource;
}

/** The editor area: a file switcher over the shared CodeMirror editor. */
export function EditorWorkspace({ documents }: Props) {
  const { store } = useAppServices();
  const [fallback] = useState(() => createInMemoryDocuments(SCRATCH_DOCUMENTS));
  const source = documents ?? fallback;

  const openFileIds = useStoreSelector((s) => s.workspace.openFileIds);
  const activeFileId = useStoreSelector((s) => s.workspace.activeFileId);
  const tabSize = useStoreSelector((s) => s.settings.tabSize);
  const lineWrapping = useStoreSelector((s) => s.settings.lineWrapping);
  const fontFamily = useStoreSelector((s) => s.settings.editorFontFamily);
  const options = useMemo(() => ({ tabSize, lineWrapping, fontFamily }), [tabSize, lineWrapping, fontFamily]);

  // Until the project service exists, open every available document on first mount.
  useEffect(() => {
    if (store.getState().workspace.openFileIds.length > 0) return;
    workspaceActions.openFiles(store, source.list().map((d) => d.id));
  }, [store, source]);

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
        <p className={styles.empty}>No file open.</p>
      )}
    </main>
  );
}
