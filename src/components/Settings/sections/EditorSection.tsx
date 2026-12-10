import { settingsActions } from "../../../app/appStore";
import { useAppServices } from "../../../app/StoreContext";
import { useStoreSelector } from "../../../hooks/useStoreSelector";
import { SETTINGS_LIMITS } from "../../../services/settings/SettingsPersistence";
import type { QuickSymbolVisibility } from "../../../types/settings";
import { effectiveEditorFontSize } from "../../../utils/fontSize";
import { ChoiceGroup, NumberField, SettingsGroup, SettingsNote, type SelectOption } from "../controls";

const QUICK_SYMBOL_OPTIONS: ReadonlyArray<SelectOption<QuickSymbolVisibility>> = [
  { value: "auto", label: "Auto on touch" },
  { value: "always", label: "Always On" },
  { value: "never", label: "Always Off" },
];

export function EditorSection() {
  const { store } = useAppServices();
  const mobile = useStoreSelector((s) => s.ui.mobileLayout);
  const size = useStoreSelector((s) => s.settings.editorFontSize);
  const quickSymbols = useStoreSelector((s) => s.settings.quickSymbolToolbar);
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
      <ChoiceGroup
        label="Quick-Symbol Toolbar"
        value={quickSymbols}
        options={QUICK_SYMBOL_OPTIONS}
        onChange={(next) => settingsActions.patch(store, { quickSymbolToolbar: next })}
      />
    </SettingsGroup>
  );
}
