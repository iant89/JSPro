import { useEffect } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The topmost open modal: the last `aria-modal` dialog in document order (nested dialogs mount after their parent). */
function topModal(): HTMLElement | null {
  const all = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]');
  return all.length === 0 ? null : (all[all.length - 1] ?? null);
}

function visibleFocusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0 && el.getAttribute("aria-hidden") !== "true");
}

/**
 * Keeps Tab / Shift+Tab inside the topmost modal dialog: focus wraps at the ends, and focus that has escaped the
 * dialog (or sits on the dialog container itself) is pulled back in. Returns true when it handled the event.
 */
function trapTabFocus(event: KeyboardEvent): boolean {
  if (event.key !== "Tab" || event.defaultPrevented) return false;
  const modal = topModal();
  if (modal === null) return false;
  const items = visibleFocusables(modal);
  const active = document.activeElement;
  if (items.length === 0) {
    event.preventDefault();
    modal.focus({ preventScroll: true });
    return true;
  }
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const inside = active instanceof Node && modal.contains(active);
  if (!inside || (active === modal && !event.shiftKey)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus({ preventScroll: true });
    return true;
  }
  if (event.shiftKey && (active === first || active === modal)) {
    event.preventDefault();
    last.focus({ preventScroll: true });
    return true;
  }
  if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus({ preventScroll: true });
    return true;
  }
  return false;
}

/** One app-wide listener: every modal dialog (and the slide-over drawers) keeps Tab inside itself. */
export function useDialogTabTrap(): void {
  useEffect(() => {
    document.addEventListener("keydown", trapTabFocus);
    return () => document.removeEventListener("keydown", trapTabFocus);
  }, []);
}
