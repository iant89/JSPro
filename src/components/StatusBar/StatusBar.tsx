import { useStoreSelector } from "../../hooks/useStoreSelector";
import type { ExecutionStatus } from "../../types/execution";
import styles from "./StatusBar.module.css";

export function statusLabel(status: ExecutionStatus): string {
  return status === "Idle" ? "Ready" : status;
}

/**
 * Shows execution status only. Cursor position and language are added with the
 * editor (P3-03) so the bar never displays values it does not have.
 */
export function StatusBar() {
  const status = useStoreSelector((s) => s.execution.status);
  return (
    <footer className={styles.bar} aria-label="Status bar">
      <span role="status" className={styles.item}>
        {statusLabel(status)}
      </span>
    </footer>
  );
}
