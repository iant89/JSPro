import { settingsActions } from "../../../app/appStore";
import { useAppServices } from "../../../app/StoreContext";
import { useStoreSelector } from "../../../hooks/useStoreSelector";
import { SETTINGS_LIMITS } from "../../../services/settings/SettingsPersistence";
import { DEFAULT_SETTINGS, type QuickSymbolVisibility } from "../../../types/settings";
import { effectiveEditorFontSize } from "../../../utils/fontSize";
import {
  ChoiceGroup,
  NumberField,
  SelectField,
  SettingsGroup,
  SettingsNote,
  SwitchRow,
  withCurrentOption,
  type SelectOption,
} from "../controls";

const QUICK_SYMBOL_OPTIONS: ReadonlyArray<SelectOption<QuickSymbolVisibility>> = [
  { value: "auto", label: "Auto on touch" },
  { value: "always", label: "Always On" },
  { value: "never", label: "Always Off" },
];

const FONT_FAMILY_OPTIONS: ReadonlyArray<SelectOption<string>> = [
  { value: DEFAULT_SETTINGS.editorFontFamily, label: "System monospace (default)" },
  { value: '"Courier New", Courier, monospace', label: "Courier New" },
  { value: '"Lucida Console", Monaco, monospace', label: "Lucida Console" },
];

const TAB_SIZE_OPTIONS: ReadonlyArray<SelectOption<number>> = [
  { value: 2, label: "2 spaces (default)" },
  { value: 4, label: "4 spaces" },
  { value: 8, label: "8 spaces" },
];

export function EditorSection() {
  const { store } = useAppServices();
  const mobile = useStoreSelector((s) => s.ui.mobileLayout);
  const size = useStoreSelector((s) => s.settings.editorFontSize);
  const quickSymbols = useStoreSelector((s) => s.settings.quickSymbolToolbar);
  const fontFamily = useStoreSelector((s) => s.settings.editorFontFamily);
  const tabSize = useStoreSelector((s) => s.settings.tabSize);
  const lineWrapping = useStoreSelector((s) => s.settings.lineWrapping);
  const { min, max } = SETTINGS_LIMITS.editorFontSize;
  const effective = effectiveEditorFontSize(size, mobile);
  return (
    <SettingsGroup label="Editor">
      <NumberField
        label="Editor font size (px)"
        hint={`Allowed ${min}-${max}. ${mobile ? `Applied size on this screen: ${effective.size}px.` : `Applied size: ${effective.size}px.`}`}
        value={size}
        min={min}
        max={max}
        onCommit={(next) => settingsActions.patch(store, { editorFontSize: next })}
      >
        {effective.clamped && (
          <SettingsNote role="alert">
            Raised to {effective.size}px on mobile to prevent the browser from zooming when you tap the editor.
          </SettingsNote>
        )}
      </NumberField>
      <SelectField
        label="Font family"
        hint="The monospace font used in the editor. Applies to the code area only."
        value={fontFamily}
        options={withCurrentOption(FONT_FAMILY_OPTIONS, fontFamily, () => "Custom (saved font)")}
        onChange={(next) => settingsActions.patch(store, { editorFontFamily: next })}
      />
      <SelectField
        label="Tab size"
        hint="Spaces inserted per indent level, and how wide a tab character is drawn."
        value={tabSize}
        options={withCurrentOption(TAB_SIZE_OPTIONS, tabSize, (v) => `${v} spaces`)}
        onChange={(next) => settingsActions.patch(store, { tabSize: next })}
      />
      <SwitchRow
        label="Line wrapping"
        hint="Wraps long lines onto the next line instead of scrolling sideways."
        checked={lineWrapping}
        onChange={(next) => settingsActions.patch(store, { lineWrapping: next })}
      />
      <ChoiceGroup
        label="Quick-Symbol Toolbar"
        value={quickSymbols}
        options={QUICK_SYMBOL_OPTIONS}
        onChange={(next) => settingsActions.patch(store, { quickSymbolToolbar: next })}
      />
    </SettingsGroup>
  );
}
