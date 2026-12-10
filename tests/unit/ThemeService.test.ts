import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppStore, settingsActions } from "../../src/app/appStore";
import type { EditorSession } from "../../src/components/Editor/EditorSession";
import { ThemeService } from "../../src/services/theme/ThemeService";
import { THEMES, THEME_MIRROR_KEY, isThemeId, resolveTheme, type ThemeDef } from "../../src/services/theme/themes";

/** A registry with a light and a high-contrast theme, so the service is tested beyond Dark Graphite. */
const TEST_THEMES: readonly ThemeDef[] = [
  ...THEMES,
  { id: "light" as never, label: "Light", appearance: "light", contrast: "normal", metaThemeColor: "#ffffff" },
  { id: "high-contrast" as never, label: "High Contrast", appearance: "dark", contrast: "more", metaThemeColor: "#000000" },
];

class FakeMedia {
  matches: boolean;
  listeners = new Set<() => void>();
  constructor(matches: boolean) {
    this.matches = matches;
  }
  addEventListener(_: string, fn: () => void) {
    this.listeners.add(fn);
  }
  removeEventListener(_: string, fn: () => void) {
    this.listeners.delete(fn);
  }
  set(value: boolean) {
    this.matches = value;
    for (const fn of [...this.listeners]) fn();
  }
}

function setup(initialStorage: Record<string, string> = {}) {
  document.head.innerHTML = '<meta name="theme-color" content="#1b1d21"><meta name="color-scheme" content="dark">';
  delete document.documentElement.dataset.theme;
  const dark = new FakeMedia(true);
  const more = new FakeMedia(false);
  const data = new Map(Object.entries(initialStorage));
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  const session = { setDark: vi.fn() };
  const sessionListeners = new Set<() => void>();
  const store = createAppStore();
  const service = new ThemeService({
    store,
    themes: TEST_THEMES,
    storage,
    matchMedia: (q: string) => (q.includes("contrast") ? more : dark) as unknown as MediaQueryList,
    getSession: () => session as unknown as EditorSession,
    subscribeSession: (l) => {
      sessionListeners.add(l);
      return () => sessionListeners.delete(l);
    },
  });
  return { store, service, dark, more, data, session, sessionListeners };
}

const metaColor = () => document.querySelector('meta[name="theme-color"]')?.getAttribute("content");

describe("resolveTheme", () => {
  it("returns a known theme, and falls back to the default for unknown values", () => {
    expect(resolveTheme("dark-graphite", { prefersDark: false, prefersMoreContrast: false }).id).toBe("dark-graphite");
    expect(resolveTheme("nope", { prefersDark: false, prefersMoreContrast: false }).id).toBe("dark-graphite");
  });
  it("follows the system appearance and contrast preference", () => {
    const at = (prefersDark: boolean, prefersMoreContrast: boolean) => resolveTheme("system", { prefersDark, prefersMoreContrast }, TEST_THEMES).id;
    expect(at(true, false)).toBe("dark-graphite");
    expect(at(false, false)).toBe("light");
    expect(at(true, true)).toBe("high-contrast");
  });
  it("the shipped registry resolves every id and the system preference", () => {
    const none = { prefersDark: true, prefersMoreContrast: false };
    for (const id of ["dark-graphite", "light", "high-contrast"]) expect(resolveTheme(id, none).id).toBe(id);
    expect(resolveTheme("system", { prefersDark: false, prefersMoreContrast: false }).id).toBe("light");
    expect(resolveTheme("system", { prefersDark: true, prefersMoreContrast: true }).id).toBe("high-contrast");
    expect(resolveTheme("system", { prefersDark: false, prefersMoreContrast: true }).id).toBe("light");
  });
  it("trusts only registered ids", () => {
    expect(isThemeId("dark-graphite")).toBe(true);
    expect(isThemeId("<script>")).toBe(false);
  });
});

describe("ThemeService", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });
  afterEach(() => ctx.service.dispose());

  it("sets data-theme, meta tags, the mirror and the editor flag from the setting", () => {
    ctx.service.start();
    expect(document.documentElement.dataset.theme).toBe("dark-graphite");
    expect(metaColor()).toBe("#1b1d21");
    expect(ctx.data.get(THEME_MIRROR_KEY)).toBe("dark-graphite");
    expect(ctx.session.setDark).toHaveBeenLastCalledWith(true);
  });

  it("switches on a settings change, including the light flag", () => {
    ctx.service.start();
    settingsActions.patch(ctx.store, { theme: "light" as never });
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(metaColor()).toBe("#ffffff");
    expect(document.querySelector('meta[name="color-scheme"]')?.getAttribute("content")).toBe("light");
    expect(ctx.data.get(THEME_MIRROR_KEY)).toBe("light");
    expect(ctx.session.setDark).toHaveBeenLastCalledWith(false);
  });

  it("applies the dark flag to an editor session that appears later", () => {
    ctx.service.start();
    ctx.session.setDark.mockClear();
    for (const l of ctx.sessionListeners) l();
    expect(ctx.session.setDark).toHaveBeenCalledWith(true);
  });

  it("follows the OS only while 'system' is selected, then removes its listeners", () => {
    ctx.service.start();
    expect(ctx.dark.listeners.size).toBe(0);
    settingsActions.patch(ctx.store, { theme: "system" as never });
    expect(ctx.dark.listeners.size).toBe(1);
    expect(ctx.more.listeners.size).toBe(1);
    ctx.dark.set(false);
    expect(document.documentElement.dataset.theme).toBe("light");
    ctx.more.matches = true;
    ctx.dark.set(true);
    expect(document.documentElement.dataset.theme).toBe("high-contrast");
    settingsActions.patch(ctx.store, { theme: "dark-graphite" });
    expect(ctx.dark.listeners.size).toBe(0);
    expect(ctx.more.listeners.size).toBe(0);
    ctx.dark.set(false);
    expect(document.documentElement.dataset.theme).toBe("dark-graphite");
  });

  it("dispose removes every subscription and listener", () => {
    settingsActions.patch(ctx.store, { theme: "system" as never });
    ctx.service.start();
    ctx.service.dispose();
    expect(ctx.dark.listeners.size).toBe(0);
    expect(ctx.sessionListeners.size).toBe(0);
    settingsActions.patch(ctx.store, { theme: "light" as never });
    expect(document.documentElement.dataset.theme).not.toBe("light");
  });

  it("corrects a stale mirror once settings are known", () => {
    const stale = setup({ [THEME_MIRROR_KEY]: "light" });
    document.documentElement.dataset.theme = "light";
    stale.service.start();
    expect(document.documentElement.dataset.theme).toBe("dark-graphite");
    expect(stale.data.get(THEME_MIRROR_KEY)).toBe("dark-graphite");
    stale.service.dispose();
  });

  it("survives blocked storage", () => {
    const store = createAppStore();
    const service = new ThemeService({
      store,
      storage: { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } },
      getSession: () => null,
      subscribeSession: () => () => undefined,
    });
    expect(() => service.start()).not.toThrow();
    service.dispose();
  });
});
