import { useGestureLock } from "../hooks/useGestureLock";
import { useStoreSelector } from "../hooks/useStoreSelector";
import { AppLayout } from "./AppLayout";
import { useKeybindings } from "./useKeybindings";

export function App() {
  const blockPinchZoom = useStoreSelector((s) => s.settings.blockPinchZoom);
  useGestureLock(blockPinchZoom);
  useKeybindings();
  return <AppLayout />;
}
