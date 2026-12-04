import { useEffect, useRef, type ReactNode } from "react";
import styles from "./Drawer.module.css";

export interface DrawerProps {
  side: "left" | "right";
  label: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Mobile slide-over. Rendered only while open: scrim tap or Escape calls
 * `onClose`; focus moves into the drawer and returns to the opener on close.
 */
export function Drawer({ side, label, onClose, children }: DrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    panel?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      // Do not steal focus back if a command run from the drawer already moved it elsewhere.
      const active = document.activeElement;
      const focusMoved = active !== null && active !== document.body && active !== panel && !panel?.contains(active);
      if (!focusMoved && opener !== null && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div className={styles.root}>
      <div className={styles.scrim} data-testid="drawer-scrim" aria-hidden="true" onClick={() => onClose()} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={`${styles.panel} ${side === "left" ? styles.left : styles.right}`}
      >
        {children}
      </div>
    </div>
  );
}
