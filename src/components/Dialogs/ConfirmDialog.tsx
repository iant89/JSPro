import { useEffect, useId, useRef } from "react";
import { Check, Trash2, X } from "lucide-react";
import styles from "./ConfirmDialog.module.css";

export interface ConfirmAction {
  id: string;
  label: string;
  /** "danger" is styled as destructive; "primary" is the suggested choice. */
  tone?: "default" | "primary" | "danger";
}

export interface ConfirmDialogProps {
  title: string;
  message: string;
  /** Rendered in order, left to right. Cancel (Escape / scrim) is separate and always available. */
  actions: readonly ConfirmAction[];
  cancelLabel?: string;
  /** Action focused when the dialog opens. Defaults to Cancel, the safe choice. */
  initialFocus?: string;
  onChoose: (id: string) => void;
  onCancel: () => void;
}

/**
 * Modal confirmation shared by the unsaved-changes guard and the Explorer's delete confirmations.
 * Controlled and presentational: mount it only while a question is pending.
 */
export function ConfirmDialog({ title, message, actions, cancelLabel = "Cancel", initialFocus, onChoose, onCancel }: ConfirmDialogProps) {
  const titleId = useId();
  const messageId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const target =
      initialFocus === undefined
        ? cancelRef.current
        : [...(dialogRef.current?.querySelectorAll<HTMLButtonElement>("button[data-action]") ?? [])].find(
            (b) => b.dataset.action === initialFocus,
          );
    (target ?? cancelRef.current)?.focus();
    return () => {
      if (opener !== null && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [initialFocus]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
      return;
    }
    if (event.key !== "Tab") return;
    // Keep focus inside the dialog.
    const buttons = [...(dialogRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (first === undefined || last === undefined) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className={styles.overlay} onKeyDown={onKeyDown}>
      <div className={styles.scrim} aria-hidden="true" onClick={onCancel} />
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        className={styles.dialog}
      >
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        <p id={messageId} className={styles.message}>
          {message}
        </p>
        <div className={styles.buttons}>
          <button ref={cancelRef} type="button" className={styles.button} onClick={onCancel}>
            <X size={16} aria-hidden="true" />
            {cancelLabel}
          </button>
          {actions.map((a) => (
            <button
              key={a.id}
              type="button"
              data-action={a.id}
              className={`${styles.button} ${a.tone === "danger" ? styles.danger : a.tone === "primary" ? styles.primary : ""}`}
              onClick={() => onChoose(a.id)}
            >
              {a.tone === "danger" ? <Trash2 size={16} aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
