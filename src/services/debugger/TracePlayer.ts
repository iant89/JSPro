import type { Breakpoint, TraceFrame } from "../../types/debugger";

/** Every way the Debugger can move through a recorded trace. */
export type TraceNavigation =
  | "first"
  | "last"
  | "forward"
  | "back"
  | "over"
  | "into"
  | "out"
  | "nextBreakpoint"
  | "previousBreakpoint";

/**
 * Indexes of the statement frames that sit on an enabled breakpoint. Only `statement` frames count: a
 * function-enter or function-exit frame is not "the line running", so it never stops at a breakpoint.
 * `fileId` of a location is null when its file is not in the project; those never match.
 */
export function breakpointHits(
  frames: readonly TraceFrame[],
  breakpointsByFile: Readonly<Record<string, readonly Breakpoint[]>>,
): number[] {
  const hits: number[] = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i] as TraceFrame;
    if (f.kind !== "statement" || f.location.fileId === null) continue;
    const list = breakpointsByFile[f.location.fileId];
    if (list?.some((b) => b.enabled && b.line === f.location.line) === true) hits.push(i);
  }
  return hits;
}

/** First statement frame after `from` whose depth passes `test`. Function-enter and -exit frames are markers, not steps to stop on. */
function nextStatement(frames: readonly TraceFrame[], from: number, test: (depth: number) => boolean): number | null {
  for (let i = from + 1; i < frames.length; i++) {
    const f = frames[i] as TraceFrame;
    if (f.kind === "statement" && test(f.depth)) return i;
  }
  return null;
}

/**
 * The step a navigation lands on, or null when it would go nowhere (the command is then disabled, not a silent no-op).
 * `current` is null before any step is selected: forward, into and over then start at step 0, and
 * breakpoint search starts from the beginning (or end for "previous").
 *
 * Forward and Back move one recorded frame, function-enter and function-exit markers included. The others
 * move between statements and use the recorded `depth` (a call at depth d records its enter, body and exit at d+1):
 *  - into: the next statement, whatever its depth (enters the call when there is one),
 *  - over: the next statement at the same depth or shallower (skips the body of a call),
 *  - out: the next statement shallower than the current one. When none follows, the last step.
 */
export function navigate(
  frames: readonly TraceFrame[],
  current: number | null,
  action: TraceNavigation,
  breakpointsByFile: Readonly<Record<string, readonly Breakpoint[]>> = {},
): number | null {
  const last = frames.length - 1;
  if (last < 0) return null;
  const at = current !== null && current >= 0 && current <= last ? current : null;
  let target: number | null = null;
  switch (action) {
    case "first":
      target = 0;
      break;
    case "last":
      target = last;
      break;
    case "forward":
      target = at === null ? 0 : at + 1;
      break;
    case "back":
      target = at === null ? null : at - 1;
      break;
    case "into":
      target = nextStatement(frames, at ?? -1, () => true);
      break;
    case "over": {
      if (at === null) {
        target = nextStatement(frames, -1, () => true);
        break;
      }
      const depth = (frames[at] as TraceFrame).depth;
      target = nextStatement(frames, at, (d) => d <= depth) ?? (at < last ? last : null);
      break;
    }
    case "out": {
      if (at === null) break;
      const depth = (frames[at] as TraceFrame).depth;
      // Nothing shallower ran afterwards (top level, or the function never returned in the trace): finish at the end.
      target = nextStatement(frames, at, (d) => d < depth) ?? (at < last ? last : null);
      break;
    }
    case "nextBreakpoint": {
      const from = at ?? -1;
      target = breakpointHits(frames, breakpointsByFile).find((i) => i > from) ?? null;
      break;
    }
    case "previousBreakpoint": {
      const from = at ?? frames.length;
      const hits = breakpointHits(frames, breakpointsByFile);
      for (let k = hits.length - 1; k >= 0; k--) {
        if ((hits[k] as number) < from) {
          target = hits[k] as number;
          break;
        }
      }
      break;
    }
  }
  if (target === null || target < 0 || target > last || target === at) return null;
  return target;
}
