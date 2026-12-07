import { Component, lazy, Suspense, useState, type ReactNode } from "react";
import { projectDialogActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import styles from "./Projects.module.css";

const loadHost = () => import("./ProjectDialogs");

/**
 * Mounted once in AppLayout. The wizard and switcher live in a separate chunk that loads the
 * first time one opens; if loading fails the user gets a message and Retry, not a blank screen.
 */
export function ProjectDialogsMount() {
  const open = useStoreSelector((s) => s.projectDialogs.dialog === "new-project" || s.projectDialogs.dialog === "switcher");
  const [Host, setHost] = useState(() => lazy(loadHost));
  const { store } = useAppServices();
  if (!open) return null;
  return (
    <LoadBoundary onClose={() => projectDialogActions.closeDialog(store)} onRetry={() => setHost(() => lazy(loadHost))}>
      <Suspense fallback={null}>
        <Host />
      </Suspense>
    </LoadBoundary>
  );
}

interface BoundaryProps {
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
        <div role="alertdialog" aria-modal="true" aria-label="Projects failed to load" className={styles.dialog}>
          <p className={styles.error}>Projects could not be loaded. Check your connection and try again.</p>
          <div className={styles.actions}>
            <button type="button" className={styles.button} onClick={this.props.onClose}>
              Close
            </button>
            <button
              type="button"
              className={`${styles.button} ${styles.primary}`}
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
