import type { AppStore } from "../../app/appStore";
import type { EditorSession } from "../../components/Editor/EditorSession";
import { getEditorSession, subscribeEditorSession } from "../../components/Editor/editorSessionRegistry";
import {
  THEMES,
  THEME_MIRROR_KEY,
  resolveTheme,
  type SystemAppearance,
  type ThemeDef,
} from "./themes";

export interface ThemeServiceOptions {
  store: AppStore;
  themes?: readonly ThemeDef[];
  doc?: Document;
  /** Source of matchMedia; absent in some test environments. */
  matchMedia?: ((query: string) => MediaQueryList) | null;
  /** Mirror storage; null disables the mirror. Defaults to localStorage when reachable. */
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
  /** Editor session lookup; defaults to the shared registry. */
  getSession?: () => EditorSession | null;
  subscribeSession?: (listener: () => void) => () => void;
}

const DARK_QUERY = "(prefers-color-scheme: dark)";
const CONTRAST_QUERY = "(prefers-contrast: more)";

/**
 * Applies the chosen theme: sets `data-theme` and the theme-color meta tag, mirrors the resolved id
 * to localStorage for the boot script, and flips the editor's dark flag. Colours come from the theme
 * CSS files, so nothing is rebuilt. "system" listens to matchMedia only while it is selected.
 */
export class ThemeService {
  private readonly store: AppStore;
  private readonly themes: readonly ThemeDef[];
  private readonly doc: Document;
  private readonly mm: ((query: string) => MediaQueryList) | null;
  private readonly storage: Pick<Storage, "getItem" | "setItem"> | null;
  private readonly getSession: () => EditorSession | null;
  private readonly subscribeSession: (listener: () => void) => () => void;
  private unsubscribers: Array<() => void> = [];
  private mediaCleanup: Array<() => void> = [];
  private preference: string | null = null;
  private current: ThemeDef | null = null;

  constructor(options: ThemeServiceOptions) {
    this.store = options.store;
    this.themes = options.themes ?? THEMES;
    this.doc = options.doc ?? document;
    this.mm =
      options.matchMedia !== undefined
        ? options.matchMedia
        : typeof window !== "undefined" && typeof window.matchMedia === "function"
          ? window.matchMedia.bind(window)
          : null;
    this.storage = options.storage !== undefined ? options.storage : safeStorage();
    this.getSession = options.getSession ?? getEditorSession;
    this.subscribeSession = options.subscribeSession ?? subscribeEditorSession;
  }

  get resolved(): ThemeDef | null {
    return this.current;
  }

  start(): void {
    if (this.unsubscribers.length > 0) return;
    this.sync();
    this.unsubscribers.push(
      this.store.subscribe(() => this.sync()),
      this.subscribeSession(() => this.applyToEditor()),
    );
  }

  dispose(): void {
    for (const off of this.unsubscribers) off();
    this.unsubscribers = [];
    this.clearMedia();
  }

  private sync(): void {
    const preference: string = this.store.getState().settings.theme;
    if (preference === this.preference) return;
    this.preference = preference;
    this.clearMedia();
    if (preference === "system") this.watchSystem();
    this.apply();
  }

  private watchSystem(): void {
    if (this.mm === null) return;
    for (const query of [DARK_QUERY, CONTRAST_QUERY]) {
      const list = this.mm(query);
      const onChange = () => this.apply();
      list.addEventListener("change", onChange);
      this.mediaCleanup.push(() => list.removeEventListener("change", onChange));
    }
  }

  private clearMedia(): void {
    for (const off of this.mediaCleanup) off();
    this.mediaCleanup = [];
  }

  private systemAppearance(): SystemAppearance {
    const matches = (query: string) => this.mm?.(query).matches ?? false;
    // Without matchMedia, "system" means the default dark theme.
    return { prefersDark: this.mm === null ? true : matches(DARK_QUERY), prefersMoreContrast: matches(CONTRAST_QUERY) };
  }

  private apply(): void {
    if (this.preference === null) return;
    const theme = resolveTheme(this.preference, this.systemAppearance(), this.themes);
    this.current = theme;
    const root = this.doc.documentElement;
    if (root.dataset.theme !== theme.id) root.dataset.theme = theme.id;
    this.setMeta("theme-color", theme.metaThemeColor);
    this.setMeta("color-scheme", theme.appearance);
    try {
      if (this.storage?.getItem(THEME_MIRROR_KEY) !== theme.id) this.storage?.setItem(THEME_MIRROR_KEY, theme.id);
    } catch {
      // Storage may be full or blocked; the mirror only avoids a first-paint flash.
    }
    this.applyToEditor();
  }

  private applyToEditor(): void {
    if (this.current === null) return;
    this.getSession()?.setDark(this.current.appearance === "dark");
  }

  private setMeta(name: string, content: string): void {
    const meta = this.doc.querySelector(`meta[name="${name}"]`);
    if (meta !== null && meta.getAttribute("content") !== content) meta.setAttribute("content", content);
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
