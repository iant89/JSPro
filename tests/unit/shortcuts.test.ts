import { describe, expect, it } from "vitest";
import { formatShortcut, isApplePlatform, matchesShortcut } from "../../src/utils/shortcuts";

const key = (k: string, mods: Partial<{ ctrl: boolean; meta: boolean; shift: boolean; alt: boolean }> = {}) => ({
  key: k,
  ctrlKey: mods.ctrl ?? false,
  metaKey: mods.meta ?? false,
  shiftKey: mods.shift ?? false,
  altKey: mods.alt ?? false,
});

describe("shortcuts", () => {
  it("maps Mod to Cmd on Apple and Ctrl elsewhere", () => {
    expect(matchesShortcut(key("s", { meta: true }), "Mod+S", true)).toBe(true);
    expect(matchesShortcut(key("s", { ctrl: true }), "Mod+S", true)).toBe(false);
    expect(matchesShortcut(key("s", { ctrl: true }), "Mod+S", false)).toBe(true);
    expect(matchesShortcut(key("s", { meta: true }), "Mod+S", false)).toBe(false);
  });

  it("requires modifiers to match exactly", () => {
    expect(matchesShortcut(key("P", { ctrl: true, shift: true }), "Mod+Shift+P", false)).toBe(true);
    expect(matchesShortcut(key("p", { ctrl: true }), "Mod+Shift+P", false)).toBe(false);
    expect(matchesShortcut(key("F5"), "F5", false)).toBe(true);
    expect(matchesShortcut(key("F5", { alt: true }), "F5", false)).toBe(false);
  });

  it("matches Option+letter by physical key when macOS changes the character", () => {
    const optionF = { key: "ƒ", code: "KeyF", ctrlKey: false, metaKey: true, shiftKey: false, altKey: true };
    expect(matchesShortcut(optionF, "Mod+Alt+F", true)).toBe(true);
    expect(matchesShortcut({ ...optionF, metaKey: false, ctrlKey: true }, "Mod+Alt+F", false)).toBe(true);
    expect(matchesShortcut({ ...optionF, altKey: false }, "Mod+Alt+F", true)).toBe(false);
    expect(matchesShortcut({ ...optionF, code: "KeyG" }, "Mod+Alt+F", true)).toBe(false);
  });

  it("formats labels per platform", () => {
    expect(formatShortcut("Mod+Shift+P", true)).toBe("⌘⇧P");
    expect(formatShortcut("Mod+Shift+P", false)).toBe("Ctrl+Shift+P");
  });

  it("detects Apple platforms", () => {
    expect(isApplePlatform("iPhone")).toBe(true);
    expect(isApplePlatform("MacIntel")).toBe(true);
    expect(isApplePlatform("Linux x86_64")).toBe(false);
  });
});
