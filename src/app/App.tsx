import { useGestureLock } from "../hooks/useGestureLock";
import { useStoreSelector } from "../hooks/useStoreSelector";
import styles from "./App.module.css";

/**
 * Phase 1 foundation shell. The real layout (TopBar, Explorer, Preview Panel,
 * Bottom Dock) lands in Phase 2; nothing here pretends to be a working control.
 */
export function App() {
  const blockPinchZoom = useStoreSelector((s) => s.settings.blockPinchZoom);
  useGestureLock(blockPinchZoom);

  return (
    <main className={styles.shell} aria-labelledby="app-title">
      <h1 id="app-title" className={styles.title}>
        JSPro
      </h1>
      <p className={styles.subtitle}>Foundation build. The IDE workspace arrives in Phase 2.</p>
    </main>
  );
}
