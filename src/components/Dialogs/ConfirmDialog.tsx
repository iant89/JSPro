import { useEffect, useRef } from "react";
import styles from "./ConfirmDialog.module.css";

export interface ConfirmAction {
  id: string;
  label: string;
  /** "danger" styles the button as destructive. Defaults to "default". */
  tone?: "danger" | "default";
}

export interface ConfirmDialogProps {
  title: string;
  message: string;
  /** Rendered in order, after the Cancel button. Put the primary action last. */
  actions: readonly ConfirmAction[];
  onChoose: (id: string) => void;
  /** Escape, scrim tap, or the Cancel button. */
  onCancel: () => void;
  cancelLabel?: string;
}

/**
 * Presentational modal confirmation (role=alertdialog). Focus starts on Cancel, so a stray
 * Enter or tap never confirms a destructive action; Tab stays inside the dialog; focus
 * returns to the opener on close. Buttons are 44px tall.
 */
export function ConfirmDialog({ title, message, actions, onChoose, onCancel, cancelLabel = "Cancel" }: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancelRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const buttons = dialogRef.current?.querySelectorAll<HTMLButtonElement>("button");
      if (buttons === undefined || buttons.length === 0) return;
      const first = buttons[0]!;
      const last = buttons[buttons.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      } else if (!dialogRef.current?.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      if (opener !== null && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div className={styles.overlay}>
      <div className={styles.scrim} data-testid="confirm-scrim" aria-hidden="true" onClick={() => onCancel()} />
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        className={styles.dialog}
      >
        <h2 id="confirm-title" className={styles.title}>
          {title}
        </h2>
        <p id="confirm-message" className={styles.message}>
          {message}
        </p>
        <div className={styles.actions}>
          <button ref={cancelRef} type="button" className={styles.button} onClick={() => onCancel()}>
            {cancelLabel}
          </button>
          {actions.map((action) => (
            <button
              key={action.id}
              type="button"
              className={`${styles.button} ${action.tone === "danger" ? styles.danger : styles.primary}`}
              onClick={() => onChoose(action.id)}
            >
              {action.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
