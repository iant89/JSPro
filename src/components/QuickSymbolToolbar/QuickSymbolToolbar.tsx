import { useSyncExternalStore } from "react";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { getEditorSession, subscribeEditorSession } from "../Editor/editorSessionRegistry";
import { insertQuickSymbol } from "./insertSymbol";
import { QUICK_SYMBOLS } from "./symbols";
import { useEditorFocus } from "./useEditorFocus";
import { isQuickSymbolToolbarVisible } from "./visibility";
import styles from "./QuickSymbolToolbar.module.css";

export const TOUCH_QUERY = "(pointer: coarse)";

/**
 * Row of code symbols docked at the bottom of the app shell. The shell height follows
 * `visualViewport` (useVisualViewport), so this sits directly above the virtual keyboard.
 * Buttons cancel `mousedown` so the editor never loses focus. `pointerdown` is left alone:
 * cancelling it on touch suppresses the click in WebKit (iOS) and blocks the row's scrolling.
 */
export function QuickSymbolToolbar() {
  const visibility = useStoreSelector((s) => s.settings.quickSymbolToolbar);
  const touch = useMediaQuery(TOUCH_QUERY);
  const session = useSyncExternalStore(subscribeEditorSession, getEditorSession, () => null);

  const focused = useEditorFocus(session?.view ?? null);

  const visible = isQuickSymbolToolbarVisible(visibility, touch, focused);
  if (!visible) return null;

  return (
    <div className={styles.toolbar} role="toolbar" aria-label="Quick symbols" data-scroll-container>
      {QUICK_SYMBOLS.map((symbol) => (
        <button
          key={symbol.name}
          type="button"
          className={styles.key}
          aria-label={symbol.name}
          disabled={session === null}
          // Keeps the editor focused (and the keyboard open): taps never move focus to the button.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            const view = getEditorSession()?.view;
            if (view === undefined) return;
            insertQuickSymbol(view, symbol);
            if (!view.hasFocus) view.focus();
          }}
        >
          {symbol.label}
        </button>
      ))}
    </div>
  );
}
