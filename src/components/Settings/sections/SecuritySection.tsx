import { lazy, Suspense } from "react";
import { SettingsGroup, SettingsNote } from "../controls";

/** The vault section is its own chunk: it loads only when Settings > Security is shown. */
const VaultSettingsSection = lazy(() => import("../../Vault/VaultSettingsSection"));

export function SecuritySection() {
  return (
    <SettingsGroup label="Security" title="CREDENTIAL VAULT">
      <Suspense fallback={<SettingsNote>Loading…</SettingsNote>}>
        <VaultSettingsSection />
      </Suspense>
    </SettingsGroup>
  );
}
