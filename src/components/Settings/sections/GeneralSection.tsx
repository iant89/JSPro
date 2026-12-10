import { LayoutPanelLeft, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { layoutActions, settingsActions } from "../../../app/appStore";
import { useAppServices } from "../../../app/StoreContext";
import { useStoreSelector } from "../../../hooks/useStoreSelector";
import { ActionButton, ConfirmBox, SettingsGroup, SettingsNote, SwitchRow } from "../controls";

export function GeneralSection() {
  const { store } = useAppServices();
  const notifyOnUpdate = useStoreSelector((s) => s.settings.notifyOnUpdate);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [layoutReset, setLayoutReset] = useState(false);
  return (
    <>
      <SettingsGroup label="Updates">
        <SwitchRow
          label="Notify about new versions"
          hint="Checks about once a minute and asks you to refresh when a new version is deployed."
          checked={notifyOnUpdate}
          onChange={(next) => settingsActions.patch(store, { notifyOnUpdate: next })}
        />
      </SettingsGroup>
      <SettingsGroup label="Reset">
        <ActionButton
          onClick={() => {
            layoutActions.reset(store);
            setLayoutReset(true);
          }}
        >
          <LayoutPanelLeft size={16} aria-hidden="true" />
          Reset layout
        </ActionButton>
        {layoutReset && <SettingsNote role="status">Layout reset to defaults.</SettingsNote>}
        {confirmingReset ? (
          <ConfirmBox label="Confirm reset all settings" text="Reset every setting to its default?">
            <ActionButton
              danger
              onClick={() => {
                settingsActions.reset(store);
                setConfirmingReset(false);
              }}
            >
              <RotateCcw size={16} aria-hidden="true" />
              Confirm reset
            </ActionButton>
            <ActionButton autoFocus onClick={() => setConfirmingReset(false)}>
              <X size={16} aria-hidden="true" />
              Cancel
            </ActionButton>
          </ConfirmBox>
        ) : (
          <ActionButton onClick={() => setConfirmingReset(true)}>
            <RotateCcw size={16} aria-hidden="true" />
            Reset all settings
          </ActionButton>
        )}
      </SettingsGroup>
    </>
  );
}
