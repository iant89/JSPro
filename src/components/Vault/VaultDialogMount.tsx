import { lazy, Suspense } from "react";
import { useStoreSelector } from "../../hooks/useStoreSelector";

const VaultUnlockDialog = lazy(() => import("./VaultUnlockDialog"));

/** Mounted once in AppLayout. The dialog chunk loads the first time it opens. */
export function VaultDialogMount() {
  const dialog = useStoreSelector((s) => s.vault.dialog);
  if (dialog !== "unlock") return null;
  return (
    <Suspense fallback={null}>
      <VaultUnlockDialog />
    </Suspense>
  );
}
