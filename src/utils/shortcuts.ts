export interface KeyLike {
  key: string;
  /** Physical key code, e.g. "KeyF". Used when Option changes the produced character (macOS Option+F gives "ƒ"). */
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export function isApplePlatform(platform: string = globalThis.navigator?.platform ?? ""): boolean {
  return /Mac|iPhone|iPad|iPod/i.test(platform);
}

/** Matches a shortcut such as "Mod+Shift+P" against a keyboard event. */
export function matchesShortcut(event: KeyLike, shortcut: string, apple = isApplePlatform()): boolean {
  const parts = shortcut.split("+");
  const key = parts.pop();
  if (key === undefined || key === "") return false;
  const mods = new Set(parts.map((p) => p.toLowerCase()));

  const wantMeta = mods.has("meta") || (apple && mods.has("mod"));
  const wantCtrl = mods.has("ctrl") || (!apple && mods.has("mod"));
  if (event.metaKey !== wantMeta) return false;
  if (event.ctrlKey !== wantCtrl) return false;
  if (event.shiftKey !== mods.has("shift")) return false;
  if (event.altKey !== mods.has("alt")) return false;

  if (event.key.toLowerCase() === key.toLowerCase()) return true;
  // With Option held, macOS replaces the character (Option+F produces "ƒ"), so match the physical letter key.
  return event.altKey && event.code === `Key${key.toUpperCase()}`;
}

/** Human-readable label, e.g. "⌘⇧P" on Apple platforms, "Ctrl+Shift+P" elsewhere. */
export function formatShortcut(shortcut: string, apple = isApplePlatform()): string {
  const parts = shortcut.split("+");
  if (apple) {
    const symbols: Record<string, string> = { mod: "⌘", meta: "⌘", ctrl: "⌃", shift: "⇧", alt: "⌥" };
    return parts.map((p) => symbols[p.toLowerCase()] ?? p.toUpperCase()).join("");
  }
  return parts.map((p) => (p.toLowerCase() === "mod" ? "Ctrl" : p.length === 1 ? p.toUpperCase() : p)).join("+");
}
