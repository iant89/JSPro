import { FilePlus, PanelRightClose, RefreshCw, Zap } from "lucide-react";
import { useCallback } from "react";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import styles from "./PreviewPanel.module.css";

/** Frame permissions: scripts, dialogs and forms only. No same-origin, popups, downloads or top navigation. */
export const PREVIEW_SANDBOX = "allow-scripts allow-modals allow-forms";

/** Preview panel content: the project's index.html in a sandboxed iframe, with refresh controls. */
export function PreviewPanel() {
  const { commands, preview } = useAppServices();
  const status = useStoreSelector((s) => s.preview.status);
  const srcdoc = useStoreSelector((s) => s.preview.srcdoc);
  const error = useStoreSelector((s) => s.preview.error);
  const stale = useStoreSelector((s) => s.preview.stale);
  const autoRefresh = useStoreSelector((s) => s.settings.previewAutoRefresh);
  const attach = useCallback((frame: HTMLIFrameElement | null) => preview?.attachFrame(frame), [preview]);

  return (
    <section className={styles.panel} aria-labelledby="preview-title">
      <header className={styles.header}>
        <h2 id="preview-title" className={styles.title}>
          PREVIEW
        </h2>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Auto-refresh"
            aria-pressed={autoRefresh}
            title={autoRefresh ? "Auto-refresh is on" : "Auto-refresh is off"}
            data-active={autoRefresh}
            onClick={() => void commands.execute("preview.toggleAutoRefresh")}
          >
            <Zap size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Refresh preview"
            disabled={!commands.isEnabled("preview.refresh")}
            onClick={() => void commands.execute("preview.refresh")}
          >
            <RefreshCw size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Close Preview"
            onClick={() => void commands.execute("view.togglePreview")}
          >
            <PanelRightClose size={20} aria-hidden="true" />
          </button>
        </div>
      </header>
      <div className={styles.status} role="status">
        {status === "building" && "Building preview…"}
        {status === "ready" && stale && "Out of date. Tap Refresh to update."}
      </div>
      <div className={styles.body}>
        {srcdoc !== null && (
          <iframe
            ref={attach}
            className={styles.frame}
            title="Live preview"
            sandbox={PREVIEW_SANDBOX}
            srcDoc={srcdoc}
          />
        )}
        {status === "idle" && srcdoc === null && <p className={styles.empty}>Starting preview…</p>}
        {status === "no-index" && (
          <div className={styles.message}>
            <p className={styles.empty}>This project has no index.html, so there is nothing to preview.</p>
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => void commands.execute("preview.createIndex")}
            >
              <FilePlus size={16} aria-hidden="true" />
              Create index.html
            </button>
          </div>
        )}
        {status === "error" && (
          <div className={styles.message} role="alert">
            <p className={styles.errorText}>{error ?? "The preview could not be built."}</p>
          </div>
        )}
      </div>
    </section>
  );
}

/** Narrow vertical handle shown on desktop while the preview is collapsed. */
export function PreviewHandle() {
  const { commands } = useAppServices();
  return (
    <button
      type="button"
      className={styles.handle}
      aria-label="Open Preview"
      aria-expanded="false"
      onClick={() => void commands.execute("view.togglePreview")}
    >
      <span className={styles.handleText} aria-hidden="true">
        PREVIEW
      </span>
    </button>
  );
}
