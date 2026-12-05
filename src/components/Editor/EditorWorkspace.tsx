import { lazy, Suspense, useMemo } from "react";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { EditorTabs } from "./EditorTabs";
import type { DocumentSource } from "./documents";
import styles from "./Editor.module.css";

// CodeMirror and the language packs are a separate chunk, fetched after first paint.
const CodeMirrorEditor = lazy(() => import("./CodeMirrorEditor").then((m) => ({ default: m.CodeMirrorEditor })));

interface Props {
  /** Defaults to the FileService cache. Tests may inject another source. */
  documents?: DocumentSource;
}

/** The editor area: a file switcher over the shared CodeMirror editor. */
export function EditorWorkspace({ documents }: Props) {
  const { workspace } = useAppServices();
  const source = documents ?? workspace.files;
  const startupError = useStoreSelector((s) => s.projects.startupError);
  // Tab labels come from the source; re-render when files are renamed or removed.
  useStoreSelector((s) => s.projects.nodes);

  const openFileIds = useStoreSelector((s) => s.workspace.openFileIds);
  const activeFileId = useStoreSelector((s) => s.workspace.activeFileId);
  const tabSize = useStoreSelector((s) => s.settings.tabSize);
  const lineWrapping = useStoreSelector((s) => s.settings.lineWrapping);
  const fontFamily = useStoreSelector((s) => s.settings.editorFontFamily);
  const options = useMemo(() => ({ tabSize, lineWrapping, fontFamily }), [tabSize, lineWrapping, fontFamily]);

  return (
    <main className={styles.area} aria-label="Editor">
      <EditorTabs source={source} />
      {activeFileId !== null && source.get(activeFileId) !== undefined ? (
        <Suspense fallback={<EditorLoading />}>
          <CodeMirrorEditor documents={source} fileId={activeFileId} options={options} openFileIds={openFileIds} />
        </Suspense>
      ) : (
        <EmptyState source={source} message={startupError} />
      )}
    </main>
  );
}

/** Shown while the editor chunk downloads. */
function EditorLoading() {
  return (
    <div className={styles.emptyArea} role="status" aria-live="polite">
      <p className={styles.empty}>Loading editor…</p>
    </div>
  );
}

/** Nothing is open: say so, and offer the project's files so a tap path to opening one always exists. */
function EmptyState({ source, message }: { source: DocumentSource; message: string | null }) {
  const { commands } = useAppServices();
  const ready = useStoreSelector((s) => s.projects.ready);
  useStoreSelector((s) => s.projects.nodes);
  const docs = ready && message === null ? source.list() : [];
  return (
    <div className={styles.emptyArea}>
      <p className={styles.empty}>{message ?? (docs.length > 0 ? "Open a file to start editing." : "No file open.")}</p>
      {docs.length > 0 ? (
        <ul className={styles.openList} aria-label="Files">
          {docs.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                className={styles.openFile}
                onClick={() => void commands.execute("editor.openFile", { fileId: d.id })}
              >
                {d.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
