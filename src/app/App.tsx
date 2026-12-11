import { useGestureLock } from "../hooks/useGestureLock";
import { useDialogTabTrap } from "../hooks/trapTabFocus";
import { useStoreSelector } from "../hooks/useStoreSelector";
import { AppLayout } from "./AppLayout";
import { useKeybindings } from "./useKeybindings";

export function App() {
  const blockPinchZoom = useStoreSelector((s) => s.settings.blockPinchZoom);
  useGestureLock(blockPinchZoom);
  useKeybindings();
  useDialogTabTrap();
  return <AppLayout />;
}
