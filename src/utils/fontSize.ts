import { MOBILE_MIN_FONT_SIZE_PX } from "../types/settings";

export interface ClampedFontSize {
  size: number;
  /** True when the requested size was raised to the mobile floor. */
  clamped: boolean;
}

/** Editor font size actually applied. On mobile it never drops below 16px. */
export function effectiveEditorFontSize(requested: number, isMobile: boolean): ClampedFontSize {
  if (isMobile && requested < MOBILE_MIN_FONT_SIZE_PX) {
    return { size: MOBILE_MIN_FONT_SIZE_PX, clamped: true };
  }
  return { size: requested, clamped: false };
}
