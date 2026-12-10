import { useId } from "react";
import { vaultActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useDialogChrome } from "../Projects/useDialogChrome";
import projectStyles from "../Projects/Projects.module.css";
import { VaultUnlockForm } from "./VaultForms";

/** Modal unlock prompt opened by `vault.unlock` and the TopBar lock indicator. Closes itself once unlocked. */
export default function VaultUnlockDialog() {
  const { store } = useAppServices();
  const titleId = useId();
  const close = () => vaultActions.closeDialog(store);
  useDialogChrome(close);
  return (
    <div className={projectStyles.overlay}>
      <div className={projectStyles.scrim} aria-hidden="true" onClick={close} />
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={projectStyles.dialog}>
        <h2 id={titleId} className={projectStyles.title}>
          Unlock credential vault
        </h2>
        <VaultUnlockForm onDone={close} onCancel={close} />
      </div>
    </div>
  );
}
