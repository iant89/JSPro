import { describe, expect, it } from "vitest";
import { breakpointHits, navigate } from "../../src/services/debugger/TracePlayer";
import type { Breakpoint, TraceFrame, TraceFrameKind } from "../../src/types/debugger";
import { asFileId } from "../../src/types/ids";

const F = asFileId("f1");
const mk = (index: number, kind: TraceFrameKind, depth: number, line: number): TraceFrame => {
  const location = { fileId: F, path: "main.ts", line, column: 1 };
  return { index, kind, location, endLocation: location, depth, callStack: [], locals: {}, unavailableLocals: [] };
};

// 0 const a = f();   (d0)
// 1   enter f        (d1)
// 2   stmt in f      (d1)
// 3   stmt in f      (d1)
// 4   exit f         (d1)
// 5 console.log(a);  (d0)
// 6 g();             (d0)
// 7   enter g        (d1)
// 8   stmt in g      (d1)
// 9   exit g         (d1)
const frames: TraceFrame[] = [
  mk(0, "statement", 0, 1),
  mk(1, "function-enter", 1, 5),
  mk(2, "statement", 1, 6),
  mk(3, "statement", 1, 7),
  mk(4, "function-exit", 1, 5),
  mk(5, "statement", 0, 2),
  mk(6, "statement", 0, 3),
  mk(7, "function-enter", 1, 10),
  mk(8, "statement", 1, 11),
  mk(9, "function-exit", 1, 10),
];
const bp = (line: number, enabled = true): Breakpoint => ({ fileId: F, line, enabled });

describe("navigate", () => {
  it("does nothing on an empty trace", () => {
    expect(navigate([], null, "forward")).toBeNull();
    expect(navigate([], null, "first")).toBeNull();
  });

  it("forward and back move one recorded frame and stop at the ends", () => {
    expect(navigate(frames, null, "forward")).toBe(0);
    expect(navigate(frames, 0, "forward")).toBe(1);
    expect(navigate(frames, 9, "forward")).toBeNull();
    expect(navigate(frames, 3, "back")).toBe(2);
    expect(navigate(frames, 0, "back")).toBeNull();
    expect(navigate(frames, null, "back")).toBeNull();
  });

  it("first and last jump to the ends, and are null when already there", () => {
    expect(navigate(frames, 4, "first")).toBe(0);
    expect(navigate(frames, 0, "first")).toBeNull();
    expect(navigate(frames, 4, "last")).toBe(9);
    expect(navigate(frames, 9, "last")).toBeNull();
  });

  it("into enters the call, skipping the function-enter marker", () => {
    expect(navigate(frames, 0, "into")).toBe(2);
    expect(navigate(frames, 3, "into")).toBe(5);
    expect(navigate(frames, null, "into")).toBe(0);
  });

  it("over skips the body of a call", () => {
    expect(navigate(frames, 0, "over")).toBe(5);
    expect(navigate(frames, 2, "over")).toBe(3);
    expect(navigate(frames, 5, "over")).toBe(6);
    expect(navigate(frames, null, "over")).toBe(0);
  });

  it("over from the last statement of a function leaves it", () => {
    expect(navigate(frames, 3, "over")).toBe(5);
  });

  it("out leaves the current function; at top level or past the end of the trace it goes to the last step", () => {
    expect(navigate(frames, 2, "out")).toBe(5);
    expect(navigate(frames, 8, "out")).toBe(9);
    expect(navigate(frames, 5, "out")).toBe(9);
    expect(navigate(frames, 9, "out")).toBeNull();
    expect(navigate(frames, null, "out")).toBeNull();
  });

  it("breakpoint hits count only statement frames on enabled breakpoints in the same file", () => {
    const bps = { [F]: [bp(6), bp(5), bp(11, false)] };
    // line 5 is only a function-enter / exit frame, line 11 is disabled
    expect(breakpointHits(frames, bps)).toEqual([2]);
    expect(breakpointHits(frames, { other: [bp(6)] })).toEqual([]);
  });

  it("next and previous breakpoint hit search from the current step", () => {
    const bps = { [F]: [bp(6), bp(2), bp(11)] };
    expect(breakpointHits(frames, bps)).toEqual([2, 5, 8]);
    expect(navigate(frames, null, "nextBreakpoint", bps)).toBe(2);
    expect(navigate(frames, 2, "nextBreakpoint", bps)).toBe(5);
    expect(navigate(frames, 8, "nextBreakpoint", bps)).toBeNull();
    expect(navigate(frames, 8, "previousBreakpoint", bps)).toBe(5);
    expect(navigate(frames, 2, "previousBreakpoint", bps)).toBeNull();
    expect(navigate(frames, null, "previousBreakpoint", bps)).toBe(8);
    expect(navigate(frames, 0, "nextBreakpoint", {})).toBeNull();
  });

  it("treats an out-of-range current step as no selection", () => {
    expect(navigate(frames, 99, "forward")).toBe(0);
  });
});
