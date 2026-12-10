import { useRef, type KeyboardEvent } from "react";

/**
 * Keyboard behavior of a radio group or tab list with a roving tabindex: only the selected item is in the
 * Tab order, and the arrow keys move the selection (and focus) with wrap-around. Home and End jump to the ends.
 * Both axes work, so it suits horizontal and vertical lists alike.
 */
export function useRovingFocus(count: number, selectedIndex: number, onSelect: (index: number) => void, isDisabled?: (index: number) => boolean) {
  const refs = useRef<Array<HTMLElement | null>>([]);

  const step = (from: number, delta: 1 | -1): number => {
    for (let i = 1; i <= count; i++) {
      const candidate = (from + delta * i + count * i) % count;
      if (isDisabled?.(candidate) !== true) return candidate;
    }
    return from;
  };

  return {
    /** Ref callback for item `index`. */
    register: (index: number) => (el: HTMLElement | null) => {
      refs.current[index] = el;
    },
    /** 0 for the selected item (or the first, when nothing is selected), -1 for the rest. */
    tabIndex: (index: number): 0 | -1 => (index === (selectedIndex >= 0 ? selectedIndex : 0) ? 0 : -1),
    onKeyDown: (event: KeyboardEvent<HTMLElement>, index: number): void => {
      if (event.altKey || event.ctrlKey || event.metaKey || count === 0) return;
      let next: number;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") next = step(index, 1);
      else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = step(index, -1);
      else if (event.key === "Home") next = isDisabled?.(0) === true ? step(0, 1) : 0;
      else if (event.key === "End") next = isDisabled?.(count - 1) === true ? step(count - 1, -1) : count - 1;
      else return;
      event.preventDefault();
      onSelect(next);
      refs.current[next]?.focus();
    },
  };
}
