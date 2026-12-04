import styles from "./EditorPlaceholder.module.css";

/** Occupies the editor area until the CodeMirror workspace lands in Phase 3 (P3-03). */
export function EditorPlaceholder() {
  return (
    <main className={styles.area} aria-label="Editor">
      <p className={styles.text}>Editor arrives in Phase 3.</p>
    </main>
  );
}
