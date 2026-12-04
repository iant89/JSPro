import type { QuickSymbolVisibility } from "../../types/settings";

/** Auto = touch device AND editor focused (PROMPT 4.5). Always On/Off ignore both. */
export function isQuickSymbolToolbarVisible(visibility: QuickSymbolVisibility, touch: boolean, editorFocused: boolean): boolean {
  if (visibility === "always") return true;
  if (visibility === "never") return false;
  return touch && editorFocused;
}
