import { useStoreSelector } from "../../hooks/useStoreSelector";
import type { ExecutionStatus } from "../../types/execution";
import { AnalysisModeIndicator } from "./AnalysisModeIndicator";
import styles from "./StatusBar.module.css";

export function statusLabel(status: ExecutionStatus): string {
  return status === "Idle" ? "Ready" : status;
}

export function formatDuration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`;
}

/**
 * Shows execution status only, with what the last run recorded: duration, the entry file, whether
 * it was stopped, the error, and whether the worker is still alive for pending timers. Cursor
 * position and language are added with the editor (P3-03) so the bar never displays values it does not have.
 */
export function StatusBar() {
  const { status, lastDurationMs, entryPath, stopped, error, workerActive } = useStoreSelector((s) => s.execution);
  const details: string[] = [];
  if (status !== "Idle" && entryPath) details.push(entryPath);
  if (stopped) details.push("stopped");
  if (lastDurationMs !== null) details.push(formatDuration(lastDurationMs));
  if (workerActive && (status === "Completed" || status === "Failed")) details.push("worker still running (Stop to end timers)");
  return (
    <footer className={styles.bar} aria-label="Status bar">
      <span role="status" className={styles.item}>
        {statusLabel(status)}
        {details.length > 0 && ` · ${details.join(" · ")}`}
      </span>
      {error !== null && (
        <span className={styles.error} title={error.message}>
          {error.name}: {error.message}
        </span>
      )}
      <AnalysisModeIndicator />
    </footer>
  );
}
