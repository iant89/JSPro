import { Check } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { CommandIcon } from "../icons/commandIcons";
import { formatShortcut } from "../../utils/shortcuts";
import type { ContextMenuPosition } from "./useContextMenu";
import styles from "./ContextMenu.module.css";

export type ContextMenuEntry =
  | {
      kind: "item";
      id: string;
      label: string;
      /** Registry-style shortcut ("Mod+F"); shown formatted for the platform. */
      shortcut?: string;
      disabled?: boolean;
      /** Command id whose icon is shown (see icons/commandIcons). */
      icon?: string;
      /** Present for toggles: renders as a checkable item. */
      checked?: boolean;
      onSelect: () => void;
    }
  | { kind: "separator"; id: string };

interface Props {
  /** Where the menu opens (viewport coordinates), or null when closed. */
  position: ContextMenuPosition | null;
  entries: readonly ContextMenuEntry[];
  label: string;
  onClose: () => void;
}

const EDGE_PX = 8;

/**
 * Floating menu opened at a point. Rendered in a portal so no panel can clip it, kept inside the
 * visual viewport, and dismissed by Escape, an outside press, scrolling or resizing.
 */
export function ContextMenu({ position, entries, label, onClose }: Props) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<ContextMenuPosition | null>(null);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (position === null || menu === null) {
      setPlaced(null);
      return;
    }
    const vv = window.visualViewport;
    const width = vv?.width ?? window.innerWidth;
    const height = vv?.height ?? window.innerHeight;
    const left = vv?.offsetLeft ?? 0;
    const top = vv?.offsetTop ?? 0;
    const rect = menu.getBoundingClientRect();
    setPlaced({
      x: Math.max(left + EDGE_PX, Math.min(position.x, left + width - rect.width - EDGE_PX)),
      y: Math.max(top + EDGE_PX, Math.min(position.y, top + height - rect.height - EDGE_PX)),
    });
  }, [position, entries.length]);

  const isOpen = position !== null;
  const touchOpened = position?.via === "touch";
  useEffect(() => {
    if (!isOpen) return undefined;
    // A touch long-press keeps focus in the editor: moving it would close the soft keyboard.
    if (!touchOpened) menuRef.current?.querySelector<HTMLElement>("[role^='menuitem']:not(:disabled)")?.focus();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element;
      // The control that opened the menu toggles it on click; closing here too would make that click reopen it.
      if (target.closest?.('[aria-haspopup="menu"][aria-expanded="true"]') != null) return;
      if (menuRef.current !== null && !menuRef.current.contains(target)) onClose();
    };
    const dismiss = () => onClose();
    // Focus may still be outside the menu (touch open), so Escape is also heard on the document.
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onEscape);
    // The soft keyboard resizing the viewport must not close a touch-opened menu.
    if (!touchOpened) window.addEventListener("resize", dismiss);
    window.addEventListener("blur", dismiss);
    document.addEventListener("scroll", dismiss, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onEscape);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
      document.removeEventListener("scroll", dismiss, true);
    };
  }, [isOpen, touchOpened, onClose]);

  if (position === null) return null;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>("[role^='menuitem']:not(:disabled)") ?? [])];
    const current = items.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => items[(index + items.length) % items.length]?.focus();
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        go(current + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        go(current < 0 ? -1 : current - 1);
        break;
      case "Home":
        event.preventDefault();
        go(0);
        break;
      case "End":
        event.preventDefault();
        go(-1);
        break;
      case "Escape":
        event.preventDefault();
        onClose();
        break;
      case "Tab":
        event.preventDefault();
        onClose();
        break;
      default:
    }
  };

  const at = placed ?? position;
  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      className={styles.menu}
      style={{ left: at.x, top: at.y, visibility: placed === null ? "hidden" : "visible" }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {entries.map((entry) => {
        if (entry.kind === "separator") return <div key={entry.id} role="separator" className={styles.separator} />;
        const toggle = entry.checked !== undefined;
        return (
          <button
            key={entry.id}
            type="button"
            role={toggle ? "menuitemcheckbox" : "menuitem"}
            aria-checked={toggle ? entry.checked : undefined}
            disabled={entry.disabled}
            className={styles.item}
            // Keeps focus (and the soft keyboard) in the editor until the command runs.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onClose();
              entry.onSelect();
            }}
          >
            <span className={styles.check} aria-hidden="true">
              {entry.checked === true && <Check size={16} />}
            </span>
            {entry.icon !== undefined && <CommandIcon id={entry.icon} />}
            <span className={styles.label}>{entry.label}</span>
            {entry.shortcut !== undefined && <span className={styles.shortcut}>{formatShortcut(entry.shortcut)}</span>}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
