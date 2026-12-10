import { useSyncExternalStore } from "react";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { resolvePolicy, type AnalysisPolicy } from "../../services/diagnostics/AnalysisPolicy";
import type { ProjectAnalysisDefault } from "../../types/diagnostics";
import styles from "./StatusBar.module.css";

/** Status bar text for a file's effective analysis mode. */
export function indicatorText(policy: AnalysisPolicy): string {
  const typescript = policy.language === "typescript" || policy.language === "tsx";
  if (!policy.semantic) return typescript ? "TypeScript · no check" : "JavaScript · no check";
  if (typescript) return "TypeScript (strict)";
  if (policy.directive === "check") return "JavaScript · @ts-check";
  return policy.mode === "javascript-checked" ? "JavaScript + type checking" : "JavaScript";
}

/**
 * Effective analysis mode of the active file: project mode plus the file's own @ts-check / @ts-nocheck,
 * re-read on every edit so it follows the directive as you type. Renders nothing for non-script files.
 */
export function AnalysisModeIndicator() {
  const { workspace } = useAppServices();
  const files = workspace.files;
  const activeFileId = useStoreSelector((s) => s.workspace.activeFileId);
  const projectMode = useStoreSelector(
    (s): ProjectAnalysisDefault => s.projects.list.find((p) => p.id === s.workspace.activeProjectId)?.analysisMode ?? "javascript",
  );
  const text = useSyncExternalStore(
    (listener) => files.subscribe((event) => (event.type === "edit" || event.type === "structure" ? listener() : undefined)),
    () => {
      if (activeFileId === null) return "";
      const node = files.get(activeFileId);
      if (node === undefined) return "";
      const policy = resolvePolicy(files.pathOf(activeFileId) ?? node.name, node.content, projectMode);
      return policy === null ? "" : indicatorText(policy);
    },
  );
  if (text === "") return null;
  return (
    <span
      className={styles.mode}
      data-testid="analysis-mode"
      title="How this file is analyzed. Change the project default in Settings › Diagnostics."
    >
      {text}
    </span>
  );
}
