import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowLeftToLine,
  ArrowRight,
  ArrowRightToLine,
  ArrowUp,
  Braces,
  ChevronsDown,
  ChevronsUp,
  ArrowLeftRight,
  Keyboard,
} from "lucide-react";
import { settingsActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { getEditorSession, subscribeEditorSession } from "../Editor/editorSessionRegistry";
import { NAV_KEYS } from "./navKeyDefs";
import type { NavKeyId } from "./navKeys";
import { QUICK_SYMBOLS } from "./symbols";
import { useEditorFocus } from "./useEditorFocus";
import { hideSoftKeyboard, isSoftKeyboardSuppressed, resetSoftKeyboard, showSoftKeyboard, subscribeSoftKeyboard } from "./softKeyboard";
import { isQuickSymbolToolbarVisible } from "./visibility";
import styles from "./QuickSymbolToolbar.module.css";

export const TOUCH_QUERY = "(pointer: coarse)";
const REPEAT_DELAY_MS = 400;
const REPEAT_INTERVAL_MS = 60;

const NAV_ICONS: Record<NavKeyId, ReactNode> = {
  left: <ArrowLeft size={20} aria-hidden />,
  right: <ArrowRight size={20} aria-hidden />,
  up: <ArrowUp size={20} aria-hidden />,
  down: <ArrowDown size={20} aria-hidden />,
  delete: <span aria-hidden>Del</span>,
  home: <ArrowLeftToLine size={20} aria-hidden />,
  end: <ArrowRightToLine size={20} aria-hidden />,
  pageUp: <ChevronsUp size={20} aria-hidden />,
  pageDown: <ChevronsDown size={20} aria-hidden />,
};

/**
 * Row of code symbols docked at the bottom of the app shell. The shell height follows
 * `visualViewport` (useVisualViewport), so this sits directly above the virtual keyboard.
 * Buttons cancel `mousedown` so the editor never loses focus. `pointerdown` is left alone:
 * cancelling it on touch suppresses the click in WebKit (iOS) and blocks the row's scrolling.
 * The leftmost button swaps the symbols for navigation keys (arrows, Del, Home/End, Page Up/Down).
 */
export function QuickSymbolToolbar() {
  const { store } = useAppServices();
  const visibility = useStoreSelector((s) => s.settings.quickSymbolToolbar);
  const mode = useStoreSelector((s) => s.settings.quickToolbarMode);
  const touch = useMediaQuery(TOUCH_QUERY);
  const session = useSyncExternalStore(subscribeEditorSession, getEditorSession, () => null);

  const focused = useEditorFocus(session?.view ?? null);
  const keyboardHidden = useSyncExternalStore(subscribeSoftKeyboard, isSoftKeyboardSuppressed, () => false);
  const view = session?.view ?? null;

  // Leaving the editor (or switching to another view) ends the hidden-keyboard state.
  useEffect(() => {
    if (!focused) resetSoftKeyboard(view);
  }, [focused, view]);
  useEffect(() => () => resetSoftKeyboard(view), [view]);

  const visible = isQuickSymbolToolbarVisible(visibility, touch, focused);
  if (!visible) return null;

  const navigation = mode === "navigation";
  const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault();

  return (
    <div className={styles.toolbar} role="toolbar" aria-label="Quick symbols" data-scroll-container>
      <button
        type="button"
        className={`${styles.key} ${styles.modeKey}`}
        aria-label={navigation ? "Show symbols" : "Show navigation keys"}
        aria-pressed={navigation}
        onMouseDown={keepFocus}
        onClick={() => {
          settingsActions.patch(store, { quickToolbarMode: navigation ? "symbols" : "navigation" });
          const active = getEditorSession();
          if (active === null) return;
          // Navigation keys replace the keyboard: hide it, keep the toolbar. Back to symbols brings it back.
          if (navigation) showSoftKeyboard(active.view);
          else if (touch) hideSoftKeyboard(active.view);
          else if (!active.view.hasFocus) active.view.focus();
        }}
      >
        {navigation ? <Braces size={20} aria-hidden /> : <ArrowLeftRight size={20} aria-hidden />}
      </button>
      {navigation && keyboardHidden && (
        <button
          type="button"
          className={`${styles.key} ${styles.modeKey}`}
          style={{ left: "calc(var(--touch-target) + var(--space-1))" }}
          aria-label="Show keyboard"
          onMouseDown={keepFocus}
          onClick={() => {
            const active = getEditorSession();
            if (active !== null) showSoftKeyboard(active.view);
          }}
        >
          <Keyboard size={20} aria-hidden />
        </button>
      )}
      {navigation
        ? NAV_KEYS.map((key) => (
            <NavKeyButton key={key.id} id={key.id} name={key.name} disabled={session === null} onMouseDown={keepFocus}>
              {NAV_ICONS[key.id]}
            </NavKeyButton>
          ))
        : QUICK_SYMBOLS.map((symbol) => (
            <button
              key={symbol.name}
              type="button"
              className={styles.key}
              aria-label={symbol.name}
              disabled={session === null}
              // Keeps the editor focused (and the keyboard open): taps never move focus to the button.
              onMouseDown={keepFocus}
              onClick={() => {
                const active = getEditorSession();
                if (active === null) return;
                active.insertSymbol(symbol);
                if (!active.view.hasFocus) active.view.focus();
              }}
            >
              {symbol.label}
            </button>
          ))}
    </div>
  );
}

interface NavKeyButtonProps {
  id: NavKeyId;
  name: string;
  disabled: boolean;
  onMouseDown: (event: { preventDefault: () => void }) => void;
  children: ReactNode;
}

/** A navigation key: acts on click, and repeats while held (started after a short delay). */
function NavKeyButton({ id, name, disabled, onMouseDown, children }: NavKeyButtonProps) {
  const delayTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeatTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const repeated = useRef(false);

  const run = () => {
    const active = getEditorSession();
    if (active === null) return;
    active.navigate(id);
    if (!active.view.hasFocus) active.view.focus();
  };

  const stop = () => {
    if (delayTimer.current !== null) clearTimeout(delayTimer.current);
    if (repeatTimer.current !== null) clearInterval(repeatTimer.current);
    delayTimer.current = null;
    repeatTimer.current = null;
  };

  useEffect(() => stop, []);

  return (
    <button
      type="button"
      className={styles.key}
      aria-label={name}
      disabled={disabled}
      onMouseDown={onMouseDown}
      onPointerDown={() => {
        stop();
        repeated.current = false;
        delayTimer.current = setTimeout(() => {
          repeated.current = true;
          run();
          repeatTimer.current = setInterval(run, REPEAT_INTERVAL_MS);
        }, REPEAT_DELAY_MS);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onClick={() => {
        // A hold already acted (repeat); its trailing click must not act once more.
        if (repeated.current) {
          repeated.current = false;
          return;
        }
        run();
      }}
    >
      {children}
    </button>
  );
}
