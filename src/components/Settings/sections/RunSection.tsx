import { settingsActions } from "../../../app/appStore";
import { useAppServices } from "../../../app/StoreContext";
import { useStoreSelector } from "../../../hooks/useStoreSelector";
import { isRunnable } from "../../../utils/virtualPath";
import { SelectField, SettingsGroup, SwitchRow, withCurrentOption, type SelectOption } from "../controls";

const STEP_LIMIT_OPTIONS: ReadonlyArray<SelectOption<number>> = [
  { value: 1_000, label: "1,000 steps" },
  { value: 10_000, label: "10,000 steps (default)" },
  { value: 100_000, label: "100,000 steps" },
  { value: 1_000_000, label: "1,000,000 steps" },
];

export function RunSection() {
  return (
    <SettingsGroup label="Run and debug">
      <EntryFileControl />
      <StepLimitControl />
      <PreviewAutoRefreshControl />
      <KeepConsoleControl />
    </SettingsGroup>
  );
}

function StepLimitControl() {
  const { store } = useAppServices();
  const limit = useStoreSelector((s) => s.settings.debuggerStepLimit);
  return (
    <SelectField
      label="Debugger trace step limit"
      hint="A recorded run stops after this many steps, which also ends infinite loops. Very large traces are cut at a size limit."
      value={limit}
      options={withCurrentOption(STEP_LIMIT_OPTIONS, limit, (v) => `${v.toLocaleString("en-US")} steps`)}
      onChange={(next) => settingsActions.patch(store, { debuggerStepLimit: next })}
    />
  );
}

function PreviewAutoRefreshControl() {
  const { store } = useAppServices();
  const enabled = useStoreSelector((s) => s.settings.previewAutoRefresh);
  return (
    <SwitchRow
      label="Preview auto-refresh"
      hint="Reloads the preview when your files change. Turn off to refresh it yourself."
      checked={enabled}
      onChange={(next) => settingsActions.patch(store, { previewAutoRefresh: next })}
    />
  );
}

function KeepConsoleControl() {
  const { store } = useAppServices();
  const keep = useStoreSelector((s) => s.settings.preserveConsoleBetweenRuns);
  return (
    <SwitchRow
      label="Keep console between runs"
      hint="Keeps earlier console output when you run again. Off clears the console at the start of each run."
      checked={keep}
      onChange={(next) => settingsActions.patch(store, { preserveConsoleBetweenRuns: next })}
    />
  );
}

function EntryFileControl() {
  const { store, workspace } = useAppServices();
  const entryFile = useStoreSelector((s) => s.settings.entryFile);
  // Re-read paths when the project's files change.
  const nodes = useStoreSelector((s) => s.projects.nodes);
  const paths = nodes
    .filter((n) => n.kind === "file")
    .map((n) => workspace.files.pathOf(n.id) ?? n.name)
    .filter(isRunnable)
    .sort();
  // A saved entry that no longer exists stays visible (and is reported by Run) rather than silently changing.
  const options = entryFile === "" || paths.includes(entryFile) ? paths : [entryFile, ...paths];
  return (
    <SelectField
      label="Entry file"
      hint="The file Run starts from. Automatic runs the file in the active tab, or main.ts when that tab is not runnable."
      value={entryFile}
      options={options.map((path) => ({ value: path, label: paths.includes(path) ? path : `${path} (missing)` }))}
      onChange={(next) => settingsActions.patch(store, { entryFile: next })}
    >
      <option value="">Automatic (active file, else main.ts)</option>
    </SelectField>
  );
}
