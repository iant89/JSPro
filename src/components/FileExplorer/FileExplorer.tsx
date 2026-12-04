import { PanelLeftClose } from "lucide-react";
import { useAppServices } from "../../app/StoreContext";
import styles from "./FileExplorer.module.css";

/** Explorer panel content. File management lands in Phase 3 (P3-07). */
export function FileExplorer() {
  const { commands } = useAppServices();
  return (
    <section className={styles.panel} aria-labelledby="explorer-title">
      <header className={styles.header}>
        <h2 id="explorer-title" className={styles.title}>
          EXPLORER
        </h2>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Close Explorer"
          onClick={() => void commands.execute("view.toggleExplorer")}
        >
          <PanelLeftClose size={20} aria-hidden="true" />
        </button>
      </header>
      <div className={styles.body} data-scroll-container>
        <p className={styles.empty}>No project open. File management arrives in Phase 3.</p>
      </div>
    </section>
  );
}
