import { settingsActions } from "../../../app/appStore";
import { useAppServices } from "../../../app/StoreContext";
import { useStoreSelector } from "../../../hooks/useStoreSelector";
import type { ProjectAnalysisDefault } from "../../../types/diagnostics";
import { ChoiceGroup, SelectField, SettingsGroup, SwitchRow, withCurrentOption, type SelectOption } from "../controls";

const DIAGNOSTICS_DELAY_OPTIONS: ReadonlyArray<SelectOption<number>> = [
  { value: 200, label: "200 ms" },
  { value: 400, label: "400 ms (default)" },
  { value: 800, label: "800 ms" },
  { value: 1500, label: "1.5 s" },
  { value: 3000, label: "3 s" },
];

const ANALYSIS_OPTIONS: ReadonlyArray<{ value: ProjectAnalysisDefault; label: string; hint: string }> = [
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

export function DiagnosticsSection() {
  const { store } = useAppServices();
  const timelineAutoRecord = useStoreSelector((s) => s.settings.timelineAutoRecord);
  const delayMs = useStoreSelector((s) => s.settings.diagnosticsDebounceMs);
  return (
    <SettingsGroup label="Diagnostics">
      <AnalysisModeControl />
      <SelectField
        label="Diagnostics delay"
        hint="Wait this long after your last edit before checking the code for problems."
        value={delayMs}
        options={withCurrentOption(DIAGNOSTICS_DELAY_OPTIONS, delayMs, (v) => `${v} ms`)}
        onChange={(next) => settingsActions.patch(store, { diagnosticsDebounceMs: next })}
      />
      <SwitchRow
        label="Automatic timeline recording"
        hint="Records when problems appear, change, move or are fixed. Keeps the latest 2,000 events per project."
        checked={timelineAutoRecord}
        onChange={(next) => settingsActions.patch(store, { timelineAutoRecord: next })}
      />
    </SettingsGroup>
  );
}

/**
 * Per-project analysis mode for JavaScript files (P6D-02). TypeScript files are always checked strictly
 * and ignore this choice.
 */
function AnalysisModeControl() {
  const { commands } = useAppServices();
  const projectName = useStoreSelector((s) => s.projects.list.find((p) => p.id === s.workspace.activeProjectId)?.name);
  const hasProject = useStoreSelector((s) => s.workspace.activeProjectId !== null);
  const mode = useStoreSelector(
    (s): ProjectAnalysisDefault => s.projects.list.find((p) => p.id === s.workspace.activeProjectId)?.analysisMode ?? "javascript",
  );
  const current = ANALYSIS_OPTIONS.find((o) => o.value === mode) ?? ANALYSIS_OPTIONS[0]!;
  return (
    <ChoiceGroup
      label={`Analysis mode${projectName !== undefined ? ` (${projectName})` : ""}`}
      hint={`${hasProject ? current.hint : "Open a project to choose its analysis mode."} TypeScript files (.ts, .tsx) are always checked strictly. Applies to this project only.`}
      value={mode}
      options={ANALYSIS_OPTIONS}
      disabled={!hasProject}
      onChange={(next) => void commands.execute("project.setAnalysisMode", { mode: next })}
    />
  );
}
