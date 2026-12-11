import { Component, lazy, Suspense, useState, type ReactNode } from "react";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { userscriptActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import type { FileId } from "../../types/ids";
import styles from "./UserscriptEditor.module.css";

const loadEditor = () => import("./UserscriptEditor").then((m) => ({ default: m.UserscriptEditor }));
const Editor = lazy(loadEditor);

/** Catches a failed chunk load; Retry builds a fresh lazy component because React.lazy caches a rejection. */
class LoadBoundary extends Component<{ onRetry: () => void; onClose: () => void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className={styles.root} data-layout="desktop">
        <div className={styles.scrim} aria-hidden="true" onClick={this.props.onClose} />
        <div className={styles.panel} role="dialog" aria-modal="true" aria-label="Userscript Editor">
          <p className={styles.status} role="status">
            Couldn't load the Userscript Editor. Check your connection and try again.
          </p>
          <div className={styles.footerButtons}>
            <button type="button" className={styles.action} onClick={this.props.onClose}>
              Close
            </button>
            <button
              type="button"
              className={styles.primary}
              onClick={() => {
                this.setState({ failed: false });
                this.props.onRetry();
              }}
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }
}

function Loaded({ fileId }: { fileId: FileId }) {
  const { store } = useAppServices();
  const [Current, setCurrent] = useState(() => Editor);
  return (
    <LoadBoundary onRetry={() => setCurrent(() => lazy(loadEditor))} onClose={() => userscriptActions.close(store)}>
      <Suspense
        fallback={
          <div className={styles.root} data-layout="desktop">
            <div className={styles.panel} role="status" aria-live="polite">
              <p className={styles.status}>Loading Userscript Editor…</p>
            </div>
          </div>
        }
      >
        <Current fileId={fileId} />
      </Suspense>
    </LoadBoundary>
  );
}

/** Mounts the lazily loaded Userscript Editor while `userscript.editorOpen`; remounts per target file. */
export function UserscriptEditorHost() {
  const open = useStoreSelector((s) => s.userscript.editorOpen);
  const fileId = useStoreSelector((s) => s.userscript.targetFileId);
  if (!open || fileId === null) return null;
  return <Loaded key={fileId} fileId={fileId} />;
}
