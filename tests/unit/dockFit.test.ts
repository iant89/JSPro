import { describe, expect, it } from "vitest";
import { dockFitForReveal } from "../../src/services/layout/dockFit";

describe("dockFitForReveal (phone: keep the revealed line visible)", () => {
  it("leaves a closed dock alone", () => {
    expect(dockFitForReveal(false, 600, 800)).toBeNull();
  });
  it("leaves a dock at or under half height alone", () => {
    expect(dockFitForReveal(true, 200, 800)).toBeNull();
    expect(dockFitForReveal(true, 400, 800)).toBeNull();
  });
  it("drops a taller-than-half dock to half the viewport", () => {
    expect(dockFitForReveal(true, 500, 800)).toEqual({ dockHeight: 400 });
  });
  it("closes a full dock (at its 70% maximum)", () => {
    expect(dockFitForReveal(true, 560, 800)).toEqual({ dockOpen: false });
    expect(dockFitForReveal(true, 4000, 800)).toEqual({ dockOpen: false });
  });
});
