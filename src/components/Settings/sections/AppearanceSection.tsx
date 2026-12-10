import { settingsActions } from "../../../app/appStore";
import { useAppServices } from "../../../app/StoreContext";
import { useStoreSelector } from "../../../hooks/useStoreSelector";
import { SettingsGroup, SwitchRow } from "../controls";
import { ThemePicker } from "../ThemePicker";

export function AppearanceSection() {
  const { store } = useAppServices();
  const theme = useStoreSelector((s) => s.settings.theme);
  const blockPinchZoom = useStoreSelector((s) => s.settings.blockPinchZoom);
  return (
    <>
      <SettingsGroup label="Theme">
        <ThemePicker value={theme} onChange={(next) => settingsActions.patch(store, { theme: next })} />
      </SettingsGroup>
      <SettingsGroup label="Display">
        <SwitchRow
          label="Block Pinch-to-Zoom"
          hint="Stops iOS Safari pinch gestures from zooming the page."
          checked={blockPinchZoom}
          onChange={(next) => settingsActions.patch(store, { blockPinchZoom: next })}
        />
      </SettingsGroup>
    </>
  );
}
