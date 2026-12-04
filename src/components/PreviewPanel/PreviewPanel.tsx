import { PanelRightClose } from "lucide-react";
import { useAppServices } from "../../app/StoreContext";
import styles from "./PreviewPanel.module.css";

/** Preview panel content. The sandboxed iframe and refresh controls land in Phase 4. */
export function PreviewPanel() {
  const { commands } = useAppServices();
  return (
    <section className={styles.panel} aria-labelledby="preview-title">
      <header className={styles.header}>
        <h2 id="preview-title" className={styles.title}>
          PREVIEW
        </h2>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Close Preview"
          onClick={() => void commands.execute("view.togglePreview")}
        >
          <PanelRightClose size={20} aria-hidden="true" />
        </button>
      </header>
      <div className={styles.body} data-scroll-container>
        <p className={styles.empty}>Live preview arrives in Phase 4.</p>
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
