import { useFullWidthLandscape } from "../hooks/useFullWidthLandscape";
import { useGestureLock } from "../hooks/useGestureLock";
import { useDialogTabTrap } from "../hooks/trapTabFocus";
import { useStoreSelector } from "../hooks/useStoreSelector";
import { AppLayout } from "./AppLayout";
import { useKeybindings } from "./useKeybindings";

export function App() {
  const blockPinchZoom = useStoreSelector((s) => s.settings.blockPinchZoom);
  useGestureLock(blockPinchZoom);
  const fullWidthLandscape = useStoreSelector((s) => s.settings.fullWidthLandscape);
  useFullWidthLandscape(fullWidthLandscape);
  useKeybindings();
  useDialogTabTrap();
  return <AppLayout />;
}
