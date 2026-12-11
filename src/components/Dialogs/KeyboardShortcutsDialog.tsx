import { X } from "lucide-react";
import { useEffect, useId, useMemo, useRef } from "react";
import { dialogActions } from "../../app/appStore";
import { listShortcuts } from "../../app/shortcutList";
import { useAppServices } from "../../app/StoreContext";
import { formatShortcut } from "../../utils/shortcuts";
import styles from "./LookupDialogs.module.css";

/** Help → Keyboard Shortcuts (P7-01). Lazy chunk; the list is generated from the command registry. */
export function KeyboardShortcutsDialog() {
  const { store, commands } = useAppServices();
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const groups = useMemo(() => listShortcuts(commands), [commands]);
  const close = () => dialogActions.setShortcutsOpen(store, false);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "F1") {
        event.preventDefault();
        dialogActions.setShortcutsOpen(store, false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener !== null && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [store]);

  return (
    <div className={styles.overlay}>
      <div className={styles.scrim} aria-hidden="true" onClick={close} />
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={styles.dialog}>
        <header className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            Keyboard Shortcuts
          </h2>
          <button ref={closeRef} type="button" className={styles.close} aria-label="Close" onClick={close}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className={styles.scroll} tabIndex={0} role="region" aria-label="Shortcut list">
          {groups.map((group) => (
            <section key={group.category} aria-label={group.category}>
              <h3 className={styles.groupTitle}>{group.category}</h3>
              <ul className={styles.list}>
                {group.rows.map((row) => (
                  <li key={row.id} className={styles.shortcutRow}>
                    <span>{row.title}</span>
                    <kbd className={styles.kbd}>{formatShortcut(row.shortcut)}</kbd>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <p className={styles.note}>
            Step shortcuts work while a trace is loaded. Without one, F11 stays the browser's full-screen key.
          </p>
        </div>
      </div>
    </div>
  );
}
