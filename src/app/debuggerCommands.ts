import { getEditorSession } from "../components/Editor/editorSessionRegistry";
import { navigate, type TraceNavigation } from "../services/debugger/TracePlayer";
import type { FileId } from "../types/ids";
import type { CommandArgs, CommandContext, CommandRegistry } from "./commands";
import { debuggerActions, layoutActions, statementsActions } from "./appStore";
import { prepareReveal } from "./revealLocation";

const STEPS: ReadonlyArray<{ action: TraceNavigation; id: string; title: string; shortcut?: string }> = [
  { action: "first", id: "debug.first", title: "First Step" },
  { action: "back", id: "debug.back", title: "Step Back", shortcut: "Shift+F10" },
  { action: "forward", id: "debug.forward", title: "Step Forward" },
  { action: "into", id: "debug.into", title: "Step Into", shortcut: "F11" },
  { action: "over", id: "debug.over", title: "Step Over", shortcut: "F10" },
  { action: "out", id: "debug.out", title: "Step Out", shortcut: "Shift+F11" },
  { action: "last", id: "debug.last", title: "Last Step" },
  { action: "previousBreakpoint", id: "debug.previousBreakpoint", title: "Previous Breakpoint Hit" },
  { action: "nextBreakpoint", id: "debug.nextBreakpoint", title: "Next Breakpoint Hit" },
];

function targetOf({ store }: CommandContext, action: TraceNavigation): number | null {
  const { trace, currentStepIndex, breakpointsByFile } = store.getState().debugger;
  return trace === null ? null : navigate(trace.frames, currentStepIndex, action, breakpointsByFile);
}

function fileArg(args: CommandArgs | undefined): FileId | null {
  const id = args?.["fileId"];
  return typeof id === "string" && id !== "" ? (id as FileId) : null;
}

function numberArg(args: CommandArgs | undefined, key: string): number | null {
  const n = args?.[key];
  return typeof n === "number" && Number.isInteger(n) && n >= 1 ? n : null;
}

/** Opens `fileId` and highlights the range in its editor without taking focus (no on-screen keyboard). */
function reveal(ctx: CommandContext, fileId: FileId, range: { startLine: number; startColumn: number; endLine: number; endColumn: number }): void {
  if (!prepareReveal(ctx, fileId)) return;
  statementsActions.requestRangeFocus(ctx.store, { fileId, ...range });
}

/**
 * Record & Trace and the step commands over the recorded trace (P5-04). Every step command is enabled only when
 * it would land on a different step, so with no trace, or at the end of one, it is disabled instead of doing nothing.
 */
export function registerDebuggerCommands(registry: CommandRegistry): void {
  registry.register({
    id: "debug.recordTrace",
    title: "Record & Trace",
    category: "Debug",
    shortcut: "Alt+F5",
    claimShortcut: true,
    when: ({ execution, store }) => (execution?.canRun() ?? false) && !store.getState().debugger.recording,
    run: async ({ execution, store }) => {
      layoutActions.showDockTab(store, "debugger");
      debuggerActions.setPreparing(store, true);
      try {
        await execution?.record();
      } finally {
        // record() resolves once the worker has started or the run failed; either way the compile is over.
        debuggerActions.setPreparing(store, false);
      }
    },
  });

  for (const { action, id, title, shortcut } of STEPS) {
    registry.register({
      id,
      title,
      category: "Debug",
      ...(shortcut !== undefined ? { shortcut, blockedInDialogs: true } : {}),
      when: (ctx) => targetOf(ctx, action) !== null,
      run: (ctx) => {
        const target = targetOf(ctx, action);
        const trace = ctx.store.getState().debugger.trace;
        const frame = target === null ? undefined : trace?.frames[target];
        if (target === null || frame === undefined) return;
        debuggerActions.setStepIndex(ctx.store, target);
        const { location, endLocation } = frame;
        if (location.fileId !== null) {
          reveal(ctx, location.fileId, {
            startLine: location.line,
            startColumn: location.column,
            endLine: endLocation.line,
            endColumn: endLocation.column,
          });
        }
      },
    });
  }

  // Selecting a step by tapping it in the Debugger tab (e.g. a breakpoint hit). Hidden: it takes an index.
  registry.register({
    id: "debug.goToStep",
    title: "Go to Step",
    category: "Debug",
    hidden: true,
    when: ({ store }, args) => {
      const n = numberArg(args, "step");
      const frames = store.getState().debugger.trace?.frames;
      return n !== null && frames !== undefined && n - 1 < frames.length;
    },
    run: (ctx, args) => {
      const n = numberArg(args, "step");
      if (n === null) return;
      const frame = ctx.store.getState().debugger.trace?.frames[n - 1];
      if (frame === undefined) return;
      debuggerActions.setStepIndex(ctx.store, n - 1);
      if (frame.location.fileId !== null) {
        reveal(ctx, frame.location.fileId, {
          startLine: frame.location.line,
          startColumn: frame.location.column,
          endLine: frame.endLocation.line,
          endColumn: frame.endLocation.column,
        });
      }
    },
  });

  // Show a source position (a call-stack entry or a breakpoint) without changing the selected step.
  registry.register({
    id: "debug.goToLocation",
    title: "Go to Location",
    category: "Debug",
    hidden: true,
    when: ({ workspace }, args) => workspace !== undefined && fileArg(args) !== null && numberArg(args, "line") !== null,
    run: (ctx, args) => {
      const fileId = fileArg(args);
      const line = numberArg(args, "line");
      if (fileId === null || line === null) return;
      const column = numberArg(args, "column") ?? 1;
      reveal(ctx, fileId, { startLine: line, startColumn: column, endLine: line, endColumn: column });
    },
  });

  registry.register({
    id: "debug.removeBreakpoint",
    title: "Remove Breakpoint",
    category: "Debug",
    hidden: true,
    when: ({ workspace }, args) => workspace !== undefined && fileArg(args) !== null && numberArg(args, "line") !== null,
    run: ({ workspace }, args) => {
      const fileId = fileArg(args);
      const line = numberArg(args, "line");
      if (workspace === undefined || fileId === null || line === null) return;
      workspace.breakpoints.replace(fileId, workspace.breakpoints.linesOf(fileId).filter((l) => l !== line));
      getEditorSession()?.syncBreakpoints(fileId);
    },
  });
}
