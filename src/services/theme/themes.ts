import type { ThemeId, ThemePreference } from "../../types/settings";

export type { ThemePreference };

export interface ThemeDef {
  id: ThemeId;
  label: string;
  /** Drives `color-scheme` expectations, the editor's dark flag and "system" matching. */
  appearance: "dark" | "light";
  /** "more" marks a high-contrast theme, preferred when the OS asks for more contrast. */
  contrast: "normal" | "more";
  /** Value of <meta name="theme-color"> (the browser chrome tint). Must equal the theme's --color-bg. */
  metaThemeColor: string;
}

/** Pure data. The colours themselves live in styles/themes/<id>.css. */
export const THEMES: readonly ThemeDef[] = [
  { id: "dark-graphite", label: "Dark Graphite", appearance: "dark", contrast: "normal", metaThemeColor: "#1b1d21" },
  { id: "light", label: "Light", appearance: "light", contrast: "normal", metaThemeColor: "#ffffff" },
  { id: "high-contrast", label: "High Contrast", appearance: "dark", contrast: "more", metaThemeColor: "#000000" },
];

export const DEFAULT_THEME_ID: ThemeId = "dark-graphite";

/** localStorage key mirroring the resolved theme id for the inline boot script in index.html. */
export const THEME_MIRROR_KEY = "jspro.theme.v1";

export interface SystemAppearance {
  prefersDark: boolean;
  prefersMoreContrast: boolean;
}

function defaultTheme(themes: readonly ThemeDef[]): ThemeDef {
  const found = themes.find((t) => t.id === DEFAULT_THEME_ID) ?? themes[0];
  if (found === undefined) throw new Error("No themes registered");
  return found;
}

/** Maps a preference to a registered theme. Unknown values fall back to the default. */
export function resolveTheme(
  preference: string,
  system: SystemAppearance,
  themes: readonly ThemeDef[] = THEMES,
): ThemeDef {
  if (preference === "system") {
    const appearance = system.prefersDark ? "dark" : "light";
    const matching = themes.filter((t) => t.appearance === appearance);
    if (system.prefersMoreContrast) {
      const more = matching.find((t) => t.contrast === "more");
      if (more !== undefined) return more;
    }
    return matching.find((t) => t.contrast === "normal" && t.id === DEFAULT_THEME_ID) ??
      matching.find((t) => t.contrast === "normal") ??
      defaultTheme(themes);
  }
  return themes.find((t) => t.id === preference) ?? defaultTheme(themes);
}

/** True when `value` is a shipped theme id (used to trust the localStorage mirror). */
export function isThemeId(value: unknown, themes: readonly ThemeDef[] = THEMES): value is ThemeId {
  return typeof value === "string" && themes.some((t) => t.id === value);
}
