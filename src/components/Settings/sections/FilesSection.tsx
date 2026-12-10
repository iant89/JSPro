import { settingsActions } from "../../../app/appStore";
import { useAppServices } from "../../../app/StoreContext";
import { useStoreSelector } from "../../../hooks/useStoreSelector";
import { SelectField, SettingsGroup, SwitchRow, withCurrentOption, type SelectOption } from "../controls";

const AUTOSAVE_DEBOUNCE_OPTIONS: ReadonlyArray<SelectOption<number>> = [
  { value: 500, label: "500 ms" },
  { value: 800, label: "800 ms (default)" },
  { value: 1000, label: "1 s" },
  { value: 2000, label: "2 s" },
  { value: 5000, label: "5 s" },
];

export function FilesSection() {
  const { store } = useAppServices();
  const enabled = useStoreSelector((s) => s.settings.autosaveEnabled);
  const debounceMs = useStoreSelector((s) => s.settings.autosaveDebounceMs);
  return (
    <SettingsGroup label="Files">
      <SwitchRow
        label="Autosave"
        hint="Saves edits to browser storage while you type."
        checked={enabled}
        onChange={(next) => settingsActions.patch(store, { autosaveEnabled: next })}
      />
      <SelectField
        label="Autosave delay"
        hint={enabled ? "Wait this long after your last edit before saving." : "Turn on autosave to change the delay."}
        value={debounceMs}
        options={withCurrentOption(AUTOSAVE_DEBOUNCE_OPTIONS, debounceMs, (v) => `${v} ms`)}
        disabled={!enabled}
        onChange={(next) => settingsActions.patch(store, { autosaveDebounceMs: next })}
      />
    </SettingsGroup>
  );
}
