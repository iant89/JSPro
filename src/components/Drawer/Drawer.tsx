import type { ReactNode } from "react";
import { useDialogFocus } from "../../hooks/useDialogFocus";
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
  const panelRef = useDialogFocus(onClose);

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
