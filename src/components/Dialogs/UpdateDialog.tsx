import { useEffect, useId, useRef, useState } from "react";
import { Clock, RefreshCw } from "lucide-react";
import { settingsActions, uiActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import styles from "./UpdateDialog.module.css";

export function UpdateDialog() {
  const version = useStoreSelector((s) => s.ui.updateAvailable);
  const enabled = useStoreSelector((s) => s.settings.notifyOnUpdate);
  return version !== null && enabled ? <UpdateDialogContent /> : null;
}

function UpdateDialogContent() {
  const { store } = useAppServices();
  const titleId = useId();
  const messageId = useId();
  const checkboxId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const laterRef = useRef<HTMLButtonElement>(null);
  const [dontNotify, setDontNotify] = useState(false);
  const memoryMode = useStoreSelector((s) => s.storage.mode === "memory");
  const unsaved = useStoreSelector((s) => s.workspace.dirtyFileIds.length > 0);
  // Honest about what a reload keeps: in memory mode nothing survives it, and unsaved edits are not stored yet.
  const safety = memoryMode
    ? "Browser storage is unavailable, so refreshing loses your work. Export the project as a ZIP first."
    : unsaved
      ? "You have unsaved changes. Save them first (Ctrl/⌘+S); the browser will ask before leaving."
      : "Your files are saved in this browser.";

  const dismiss = () => {
    if (dontNotify) settingsActions.patch(store, { notifyOnUpdate: false });
    uiActions.setUpdateAvailable(store, null);
  };
  const refresh = () => {
    if (dontNotify) settingsActions.patch(store, { notifyOnUpdate: false });
    window.location.reload();
  };

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    laterRef.current?.focus();
    return () => {
      if (opener !== null && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>("button, input") ?? [])];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (first === undefined || last === undefined) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className={styles.overlay} onKeyDown={onKeyDown}>
      <div className={styles.scrim} aria-hidden="true" onClick={dismiss} />
      <div ref={dialogRef} role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={messageId} className={styles.dialog}>
        <h2 id={titleId} className={styles.title}>
          New version available
        </h2>
        <p id={messageId} className={styles.message}>
          A newer version of JSPro has been deployed. Refresh the page to launch it. {safety}
        </p>
        <label htmlFor={checkboxId} className={styles.check}>
          <input id={checkboxId} type="checkbox" checked={dontNotify} onChange={(e) => setDontNotify(e.target.checked)} />
          <span>Don&apos;t notify me again</span>
        </label>
        <div className={styles.buttons}>
          <button ref={laterRef} type="button" className={styles.button} onClick={dismiss}>
            <Clock size={16} aria-hidden="true" />
            Later
          </button>
          <button type="button" className={`${styles.button} ${styles.primary}`} onClick={refresh}>
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>
    </div>
  );
}
