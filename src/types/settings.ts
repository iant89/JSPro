import type { VaultAutoLockMinutes } from "./vault";

export type ThemeId = "dark-graphite" | "light" | "high-contrast";
/** What the user picks: a theme id, or "system" to follow the OS. */
export type ThemePreference = ThemeId | "system";
export type QuickSymbolVisibility = "auto" | "always" | "never";
/** Which key set the Quick-Symbol toolbar shows. */
export type QuickToolbarMode = "symbols" | "navigation";
export type BottomDockTab = "console" | "problems" | "statements" | "debugger" | "timeline";

/** Minimum font size for inputs/editor on mobile to prevent iOS focus-zoom. */
export const MOBILE_MIN_FONT_SIZE_PX = 16;
/** Minimum touch target edge, per PROMPT.md section 4.1. */
export const MIN_TOUCH_TARGET_PX = 44;

export interface AppSettings {
  theme: ThemePreference;
  editorFontSize: number;
  editorFontFamily: string;
  tabSize: number;
  lineWrapping: boolean;
  quickSymbolToolbar: QuickSymbolVisibility;
  quickToolbarMode: QuickToolbarMode;
  /** iOS Safari gesturestart lock. ON by default. */
  blockPinchZoom: boolean;
  /** Landscape only: ignore the left/right safe-area insets so the app fills the notch side. OFF by default. */
  fullWidthLandscape: boolean;
  autosaveEnabled: boolean;
  autosaveDebounceMs: number;
  diagnosticsDebounceMs: number;
  timelineAutoRecord: boolean;
  previewAutoRefresh: boolean;
  preserveConsoleBetweenRuns: boolean;
  debuggerStepLimit: number;
  /** Project path of the file Run starts from (e.g. "src/main.ts"). Empty = automatic (active file, else main.ts, else the first runnable file). */
  entryFile: string;
  /** Show a dialog when a newer deployed build is detected. Turned off by "Don't notify me again". */
  notifyOnUpdate: boolean;
  /** Failed credential-vault unlock attempts before the vault is erased (3-10). */
  vaultAttemptLimit: number;
  /** Idle minutes before the credential vault locks itself. */
  vaultAutoLockMinutes: VaultAutoLockMinutes;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark-graphite",
  editorFontSize: 16,
  editorFontFamily:
    'ui-monospace, "SF Mono", "Cascadia Code", "JetBrains Mono", Menlo, Consolas, monospace',
  tabSize: 2,
  lineWrapping: false,
  quickSymbolToolbar: "auto",
  quickToolbarMode: "symbols",
  blockPinchZoom: true,
  fullWidthLandscape: false,
  autosaveEnabled: true,
  autosaveDebounceMs: 800,
  diagnosticsDebounceMs: 400,
  timelineAutoRecord: true,
  previewAutoRefresh: true,
  preserveConsoleBetweenRuns: false,
  debuggerStepLimit: 10_000,
  entryFile: "",
  notifyOnUpdate: true,
  vaultAttemptLimit: 5,
  vaultAutoLockMinutes: 15,
};

export interface LayoutState {
  explorerOpen: boolean;
  explorerWidth: number;
  previewOpen: boolean;
  previewWidth: number;
  dockOpen: boolean;
  dockHeight: number;
  dockTab: BottomDockTab;
}

export const DEFAULT_LAYOUT: LayoutState = {
  explorerOpen: false,
  explorerWidth: 240,
  previewOpen: false,
  previewWidth: 380,
  dockOpen: true,
  dockHeight: 200,
  dockTab: "console",
};
