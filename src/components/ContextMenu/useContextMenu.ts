import { useCallback, useEffect, useRef, useState, type PointerEvent, type MouseEvent } from "react";

export interface ContextMenuPosition {
  x: number;
  y: number;
  /**
   * How the menu was opened. A touch-opened menu leaves focus where it is so the soft keyboard stays up;
   * keyboard and pointer opens move focus into the menu.
   */
  via?: "touch" | "pointer" | "keyboard";
}

/** How long a finger must rest before the menu opens, and how far it may drift (CSS px). */
export const LONG_PRESS_MS = 500;
export const LONG_PRESS_SLOP_PX = 10;
/** Android fires a native `contextmenu` right after a long press; it must not reopen or flicker the menu. */
const NATIVE_DUPLICATE_WINDOW_MS = 800;

export interface ContextMenuTriggerProps {
  onContextMenu: (event: MouseEvent) => void;
  onPointerDown: (event: PointerEvent) => void;
  onPointerMove: (event: PointerEvent) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
}

export interface ContextMenuController {
  position: ContextMenuPosition | null;
  open: (position: ContextMenuPosition) => void;
  close: () => void;
  /** Spread onto the element that opens the menu: right-click, and long-press for touch. */
  triggerProps: ContextMenuTriggerProps;
}

/**
 * Open state for a context menu plus its triggers: right-click (and the Menu key) via `contextmenu`,
 * and a touch long-press for browsers that never fire `contextmenu` for touch (iOS Safari).
 *
 * The long-press only listens; it never calls preventDefault on `pointerdown`, so taps, scrolling and
 * the native text selection keep working. Only the `contextmenu` event itself is cancelled.
 */
export function useContextMenu(): ContextMenuController {
  const [position, setPosition] = useState<ContextMenuPosition | null>(null);
  const timer = useRef<number | null>(null);
  const origin = useRef<ContextMenuPosition | null>(null);
  const lastLongPressAt = useRef(0);

  const stopWatching = useRef<(() => void) | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    origin.current = null;
    stopWatching.current?.();
    stopWatching.current = null;
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const open = useCallback((next: ContextMenuPosition) => setPosition(next), []);
  const close = useCallback(() => setPosition(null), []);

  const triggerProps: ContextMenuTriggerProps = {
    onContextMenu: (event) => {
      event.preventDefault();
      if (Date.now() - lastLongPressAt.current < NATIVE_DUPLICATE_WINDOW_MS) return;
      // detail is 0 for the Menu key / Shift+F10, which have no pointer position.
      setPosition({ x: event.clientX, y: event.clientY, via: event.detail === 0 ? "keyboard" : "pointer" });
    },
    onPointerDown: (event) => {
      if (event.pointerType !== "touch" || !event.isPrimary) return;
      clearTimer();
      // The gutter belongs to the breakpoint gestures; a tap there must never arm a long-press.
      if (event.target instanceof Element && event.target.closest(".cm-gutters") !== null) return;
      // The element under the finger can be replaced mid-tap (a toggled breakpoint re-renders the gutter), and
      // events for a detached node never reach React, so the release is also watched on the window.
      const release = (): void => clearTimer();
      window.addEventListener("pointerup", release, true);
      window.addEventListener("pointercancel", release, true);
      stopWatching.current = () => {
        window.removeEventListener("pointerup", release, true);
        window.removeEventListener("pointercancel", release, true);
      };
      const start = { x: event.clientX, y: event.clientY, via: "touch" as const };
      origin.current = start;
      timer.current = window.setTimeout(() => {
        timer.current = null;
        lastLongPressAt.current = Date.now();
        setPosition(start);
      }, LONG_PRESS_MS);
    },
    onPointerMove: (event) => {
      const start = origin.current;
      if (start === null) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > LONG_PRESS_SLOP_PX) clearTimer();
    },
    onPointerUp: clearTimer,
    onPointerCancel: clearTimer,
  };

  return { position, open, close, triggerProps };
}
