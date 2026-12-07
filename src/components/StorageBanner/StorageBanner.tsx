import { useStoreSelector } from "../../hooks/useStoreSelector";
import { Archive } from "lucide-react";
import { useAppServices } from "../../app/StoreContext";
import styles from "./StorageBanner.module.css";

/** Shown for the whole session when browser storage is unavailable and JSPro runs in memory. */
export function StorageBanner() {
  const { commands } = useAppServices();
  const mode = useStoreSelector((s) => s.storage.mode);
  if (mode !== "memory") return null;
  return (
    <div className={styles.banner} role="status" data-testid="storage-banner">
      <p className={styles.text}>
        <strong>In-memory mode.</strong> Browser storage is unavailable, so your work won&apos;t be saved when you close
        or reload this tab. Export your project to keep it.
      </p>
      <button type="button" className={styles.button} onClick={() => void commands.execute("file.exportProjectZip")}>
        <Archive size={16} aria-hidden="true" />
        Export Project (ZIP)
      </button>
    </div>
  );
}
