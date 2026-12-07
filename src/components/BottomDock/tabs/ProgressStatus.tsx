import { Loader2 } from "lucide-react";
import styles from "./ProgressStatus.module.css";

export interface ProgressStatusProps {
  /** What is happening now, e.g. "Compiling instrumented code". */
  state: string;
  /** Extra detail such as a step count. */
  detail?: string;
  /** 0..1 when the work has a measurable total; omit for an honest indeterminate bar. */
  fraction?: number;
}

/** Spinner, state text and a progress bar. Indeterminate unless the caller has a real fraction. */
export function ProgressStatus({ state, detail, fraction }: ProgressStatusProps) {
  const value = fraction === undefined ? undefined : Math.min(1, Math.max(0, fraction));
  return (
    <div className={styles.root} role="status" aria-live="polite">
      <div className={styles.line}>
        <Loader2 size={16} className={styles.spinner} aria-hidden={true} />
        <span>{state}</span>
        {detail !== undefined && <span className={styles.detail}>{detail}</span>}
      </div>
      <progress
        className={styles.bar}
        aria-label={state}
        {...(value === undefined ? {} : { max: 100, value: Math.round(value * 100) })}
      />
    </div>
  );
}
