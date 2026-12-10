import { Lock, LockOpen } from "lucide-react";
import { useAppServices } from "../../app/StoreContext";
import { useVault } from "../../hooks/useVault";
import styles from "./Vault.module.css";

/**
 * TopBar lock icon. Hidden while no vault exists (nothing to show). Locked: tap opens the unlock dialog.
 * Unlocked: tap locks now. Both go through the command registry.
 */
export function VaultIndicator() {
  const { commands } = useAppServices();
  const { snapshot } = useVault();
  if (snapshot.status === "absent") return null;
  const locked = snapshot.status === "locked";
  const commandId = locked ? "vault.unlock" : "vault.lock";
  return (
    <button
      type="button"
      className={styles.indicator}
      data-state={snapshot.status}
      aria-label={locked ? "Credential vault locked. Unlock" : "Credential vault unlocked. Lock now"}
      onClick={() => void commands.execute(commandId)}
    >
      {locked ? <Lock size={20} aria-hidden="true" /> : <LockOpen size={20} aria-hidden="true" />}
    </button>
  );
}
