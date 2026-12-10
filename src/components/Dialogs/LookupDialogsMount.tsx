import { Component, lazy, Suspense, useState, type ComponentType, type ReactNode } from "react";
import { dialogActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import styles from "./LookupDialogs.module.css";

const loadOpenFile = () => import("./OpenFileDialog").then((m) => ({ default: m.OpenFileDialog }));
const loadShortcuts = () => import("./KeyboardShortcutsDialog").then((m) => ({ default: m.KeyboardShortcutsDialog }));

/** Mounted once in AppLayout. Open File and Keyboard Shortcuts are separate chunks that load on first use. */
export function LookupDialogsMount() {
  const { store } = useAppServices();
  const openFile = useStoreSelector((s) => s.dialogs.openFile);
  const shortcuts = useStoreSelector((s) => s.dialogs.shortcuts);
  return (
    <>
      {openFile && (
        <LazyDialog label="Open File" load={loadOpenFile} onClose={() => dialogActions.setOpenFileOpen(store, false)} />
      )}
      {shortcuts && (
        <LazyDialog label="Keyboard Shortcuts" load={loadShortcuts} onClose={() => dialogActions.setShortcutsOpen(store, false)} />
      )}
    </>
  );
}

function LazyDialog({ label, load, onClose }: { label: string; load: () => Promise<{ default: ComponentType }>; onClose: () => void }) {
  // React.lazy caches a rejected import, so Retry builds a fresh lazy component.
  const [Dialog, setDialog] = useState(() => lazy(load));
  return (
    <LoadBoundary label={label} onClose={onClose} onRetry={() => setDialog(() => lazy(load))}>
      <Suspense fallback={null}>
        <Dialog />
      </Suspense>
    </LoadBoundary>
  );
}

interface BoundaryProps {
  label: string;
  children: ReactNode;
  onClose: () => void;
  onRetry: () => void;
}

class LoadBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className={styles.overlay}>
        <div className={styles.scrim} aria-hidden="true" onClick={this.props.onClose} />
        <div role="alertdialog" aria-modal="true" aria-label={`${this.props.label} failed to load`} className={styles.dialog}>
          <p className={styles.empty}>{this.props.label} could not be loaded. Check your connection and try again.</p>
          <div className={styles.failActions}>
            <button type="button" className={styles.failButton} onClick={this.props.onClose}>
              Close
            </button>
            <button
              type="button"
              className={styles.failButton}
              onClick={() => {
                this.props.onRetry();
                this.setState({ failed: false });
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
