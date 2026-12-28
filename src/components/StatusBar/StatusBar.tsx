import { useStoreSelector } from "../../hooks/useStoreSelector";
import type { ExecutionStatus } from "../../types/execution";
import { AnalysisModeIndicator } from "./AnalysisModeIndicator";
import { CursorPosition, LanguageIndicator } from "./EditorInfo";
import styles from "./StatusBar.module.css";

export function statusLabel(status: ExecutionStatus): string {
  return status === "Idle" ? "Ready" : status;
}

export function formatDuration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`;
}

/**
 * Shows execution status with what the last run recorded (duration, entry file, stopped, error, a live
 * worker), plus the editor's cursor position and the language of the active file. Each piece renders
 * only when its value exists, so the bar never displays values it does not have.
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
      <span className={styles.editorInfo}>
        <CursorPosition />
        <LanguageIndicator />
        <AnalysisModeIndicator />
      </span>
    </footer>
  );
}
