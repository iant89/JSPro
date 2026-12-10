import { lazy, Suspense } from "react";
import { gitActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";

const CommitPushDialog = lazy(() => import("./CommitPushDialog").then((m) => ({ default: m.CommitPushDialog })));

/** Mounted once in AppLayout. The dialog is its own chunk and loads the first time Commit & Push opens. */
export function CommitPushMount() {
  const open = useStoreSelector((s) => s.git.pushDialogOpen);
  const { store } = useAppServices();
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <CommitPushDialog onClose={() => gitActions.setPushDialogOpen(store, false)} />
    </Suspense>
  );
}
