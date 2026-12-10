import { useId } from "react";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import type { ProjectAnalysisDefault } from "../../types/diagnostics";
import styles from "./SettingsDrawer.module.css";

const OPTIONS: ReadonlyArray<{ value: ProjectAnalysisDefault; label: string; hint: string }> = [
  {
    value: "javascript",
    label: "JavaScript",
    hint: "Plain JavaScript: missing type annotations are not reported, and null and unknown-property findings are warnings.",
  },
  {
    value: "javascript-checked",
    label: "JavaScript + type checking",
    hint: "JavaScript files are checked like TypeScript files, and those findings are errors.",
  },
];

/**
 * Per-project analysis mode for JavaScript files (P6D-02). Self-contained so it can move to another
 * settings section without changes. TypeScript files are always checked strictly and ignore this choice.
 */
export function AnalysisModeControl() {
  const { commands } = useAppServices();
  const labelId = useId();
  const hintId = useId();
  const projectName = useStoreSelector((s) => s.projects.list.find((p) => p.id === s.workspace.activeProjectId)?.name);
  const hasProject = useStoreSelector((s) => s.workspace.activeProjectId !== null);
  const mode = useStoreSelector(
    (s): ProjectAnalysisDefault => s.projects.list.find((p) => p.id === s.workspace.activeProjectId)?.analysisMode ?? "javascript",
  );
  const current = OPTIONS.find((o) => o.value === mode) ?? OPTIONS[0]!;
  return (
    <div className={styles.field} role="radiogroup" aria-labelledby={labelId} aria-describedby={hintId}>
      <span id={labelId} className={styles.label}>
        Analysis mode{projectName !== undefined ? ` (${projectName})` : ""}
      </span>
      <div className={styles.confirmButtons}>
        {OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={mode === option.value}
            disabled={!hasProject}
            className={styles.choice}
            onClick={() => void commands.execute("project.setAnalysisMode", { mode: option.value })}
          >
            {option.label}
          </button>
        ))}
      </div>
      <span id={hintId} className={styles.hint}>
        {hasProject ? current.hint : "Open a project to choose its analysis mode."} TypeScript files (.ts, .tsx) are always checked strictly. Applies to this project only.
      </span>
    </div>
  );
}
