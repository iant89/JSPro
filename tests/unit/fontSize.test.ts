import { describe, expect, it } from "vitest";
import { effectiveEditorFontSize } from "../../src/utils/fontSize";

describe("effectiveEditorFontSize", () => {
  it("raises sizes below 16px on mobile and reports it", () => {
    expect(effectiveEditorFontSize(12, true)).toEqual({ size: 16, clamped: true });
  });
  it("keeps the requested size on desktop", () => {
    expect(effectiveEditorFontSize(12, false)).toEqual({ size: 12, clamped: false });
  });
  it("keeps sizes at or above the floor on mobile", () => {
    expect(effectiveEditorFontSize(18, true)).toEqual({ size: 18, clamped: false });
  });
});
