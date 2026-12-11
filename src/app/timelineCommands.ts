import type { CommandArgs, CommandRegistry } from "./commands";
import { diagnosticsActions } from "./appStore";
import { prepareReveal } from "./revealLocation";
import { resolveEventTarget, eventDiagnostic } from "../services/timeline/resolveEventTarget";

function eventIdArg(args: CommandArgs | undefined): string | null {
  const id = args?.["eventId"];
  return typeof id === "string" && id !== "" ? id : null;
}

/**
 * Timeline tab commands. `timeline.goTo` takes an `eventId` (hidden from menus). It opens the file and
 * reveals the problem where it is now; if the problem is gone it reveals the recorded line. The tab says
 * which of these applies before the tap (see `resolveEventTarget`).
 */
export function registerTimelineCommands(registry: CommandRegistry): void {
  registry.register({
    id: "timeline.goTo",
    title: "Go to Timeline Event",
    category: "View",
    hidden: true,
    when: ({ store, workspace }, args) => {
      const id = eventIdArg(args);
      if (workspace === undefined || id === null) return false;
      const s = store.getState();
      const event = s.timeline.events.find((e) => e.id === id);
      if (event === undefined) return false;
      const target = resolveEventTarget(event, s.diagnostics.items, (f) => workspace.files.pathOf(f) !== undefined);
      return target.kind !== "none" && target.kind !== "file-deleted";
    },
    run: (ctx, args) => {
      const { store, workspace } = ctx;
      const id = eventIdArg(args);
      if (id === null || workspace === undefined) return;
      const s = store.getState();
      const event = s.timeline.events.find((e) => e.id === id);
      if (event === undefined) return;
      const target = resolveEventTarget(event, s.diagnostics.items, (f) => workspace.files.pathOf(f) !== undefined);
      if (target.kind === "none" || target.kind === "file-deleted") return;
      if (target.kind === "recorded") {
        if (!prepareReveal(ctx, target.fileId)) return;
        if (target.line !== undefined) {
          const d = eventDiagnostic(event);
          diagnosticsActions.requestFocusAt(store, {
            fileId: target.fileId,
            startLine: target.line,
            startColumn: target.column ?? null,
            endLine: d?.endLine ?? null,
            endColumn: d?.endColumn ?? null,
          });
        }
        return;
      }
      if (!prepareReveal(ctx, target.live.fileId)) return;
      diagnosticsActions.requestFocus(store, target.live.id);
    },
  });

  registry.register({
    id: "timeline.clear",
    title: "Clear Timeline",
    category: "View",
    when: ({ store, timeline }) => {
      const s = store.getState();
      return timeline !== undefined && s.workspace.activeProjectId !== null && s.timeline.events.length > 0;
    },
    run: async ({ store, timeline, workspace }) => {
      const projectId = store.getState().workspace.activeProjectId;
      if (timeline === undefined || workspace === undefined || projectId === null) return;
      const eventCount = store.getState().timeline.events.length;
      if (!(await workspace.confirmations.confirm({ kind: "clear-timeline", eventCount }))) return;
      await timeline.clear(projectId);
    },
  });
}
