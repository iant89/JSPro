import { Component, lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { EditorTabs } from "./EditorTabs";
import { loadCodeMirrorEditor } from "./loadEditor";
import type { DocumentSource } from "./documents";
import styles from "./Editor.module.css";

// CodeMirror and the language packs are a separate chunk, fetched after first paint.
const initialEditor = lazy(loadCodeMirrorEditor);

/** Catches a failed chunk load so the rest of the app keeps running. */
class LoadErrorBoundary extends Component<{ onRetry: () => void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className={styles.emptyArea} role="status">
        <p className={styles.empty}>Couldn't load the editor. Check your connection and try again.</p>
        <button
          type="button"
          className={styles.openFile}
          onClick={() => {
            this.setState({ failed: false });
            this.props.onRetry();
          }}
        >
          Retry
        </button>
      </div>
    );
  }
}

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

  // React.lazy caches a rejected import, so Retry builds a fresh lazy component.
  const [EditorComponent, setEditorComponent] = useState(() => initialEditor);
  const retry = () => setEditorComponent(() => lazy(loadCodeMirrorEditor));

  return (
    <main className={styles.area} aria-label="Editor">
      <EditorTabs source={source} />
      {activeFileId !== null && source.get(activeFileId) !== undefined ? (
        <LoadErrorBoundary onRetry={retry}>
          <Suspense fallback={<EditorLoading />}>
            <EditorComponent documents={source} fileId={activeFileId} options={options} openFileIds={openFileIds} />
          </Suspense>
        </LoadErrorBoundary>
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
