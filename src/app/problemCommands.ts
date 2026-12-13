import type { CommandArgs, CommandContext, CommandRegistry } from "./commands";
import { diagnosticsActions, layoutActions, notificationActions } from "./appStore";
import type { DiagnosticsSlice } from "./slices/diagnostics";
import type { Diagnostic } from "../types/diagnostics";
import { hiddenKeyOf } from "../types/diagnostics";
import { prepareReveal } from "./revealLocation";
import { locationText } from "../components/BottomDock/tabs/problemsModel";

function diagnosticIdArg(args: CommandArgs | undefined): string | null {
  const id = args?.["diagnosticId"];
  return typeof id === "string" && id !== "" ? id : null;
}

/**
 * Run menu "Analyze Code": runs one diagnostics analysis now (no debounce) and shows the Problems tab.
 * Disabled while diagnostics are not wired or an analysis is already running.
 */
export function registerAnalyzeCommand(registry: CommandRegistry): void {
  registry.register({
    id: "run.analyze",
    title: "Analyze Code",
    category: "Debug",
    shortcut: "Mod+Alt+Shift+A",
    when: ({ diagnostics, store }) => diagnostics !== undefined && store.getState().diagnostics.status !== "analyzing",
    run: async ({ store, diagnostics }) => {
      if (diagnostics === undefined) return;
      layoutActions.showDockTab(store, "problems");
      await diagnostics.runNow();
    },
  });
}

/**
 * Problems tab commands. `problems.goTo` opens the problem's file (through TabService) and asks the
 * editor to select and reveal the range. It takes a `diagnosticId`, so it is hidden from menus.
 */
export function registerProblemCommands(registry: CommandRegistry): void {
  registry.register({
    id: "problems.goTo",
    title: "Go to Problem",
    category: "View",
    hidden: true,
    when: (ctx, args) => {
      const id = diagnosticIdArg(args);
      return ctx.workspace !== undefined && id !== null && findDiagnostic(ctx.store.getState().diagnostics, id) !== undefined;
    },
    run: (ctx, args) => {
      const id = diagnosticIdArg(args);
      if (id === null) return;
      const diagnostic = findDiagnostic(ctx.store.getState().diagnostics, id);
      if (diagnostic === undefined) return;
      if (!prepareReveal(ctx, diagnostic.fileId)) return;
      diagnosticsActions.requestFocus(ctx.store, id);
    },
  });
  registry.register({
    id: "problems.copy",
    title: "Copy Problem",
    category: "Edit",
    hidden: true,
    when: (ctx, args) => {
      const id = diagnosticIdArg(args);
      return id !== null && findDiagnostic(ctx.store.getState().diagnostics, id) !== undefined;
    },
    run: async (ctx, args) => {
      const id = diagnosticIdArg(args);
      const d = id === null ? undefined : findDiagnostic(ctx.store.getState().diagnostics, id);
      if (d === undefined) return;
      const path = ctx.workspace?.files.pathOf(d.fileId);
      const where = locationText(d);
      const text = `${d.category}: ${d.message}${d.code !== undefined ? ` (${d.code})` : ""}${path !== undefined ? ` at ${path}${where !== "" ? `:${where}` : ""}` : ""}`;
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        notificationActions.push(ctx.store, "warning", "The browser blocked clipboard access, so nothing was copied.");
      }
    },
  });
}

function findDiagnostic(slice: DiagnosticsSlice, id: string): Diagnostic | undefined {
  return slice.items.find((d) => d.id === id) ?? slice.hiddenItems.find((d) => d.id === id);
}

async function saveRules(ctx: CommandContext, change: (rules: { codes: string[]; fingerprints: string[] }) => { codes: string[]; fingerprints: string[] }): Promise<void> {
  const workspace = ctx.workspace;
  const projectId = workspace?.projects.activeProjectId ?? null;
  if (workspace === undefined || projectId === null) return;
  const current = ctx.store.getState().diagnostics.hiddenRules;
  try {
    await workspace.projects.setHiddenWarnings(projectId, change({ codes: [...current.codes], fingerprints: [...current.fingerprints] }));
  } catch (error) {
    notificationActions.push(ctx.store, "error", error instanceof Error ? error.message : String(error));
  }
}

/**
 * Hide / unhide warnings (per project; warnings only, errors are never hidden). They take a `diagnosticId`
 * and are hidden from menus: the Problems tab's context menu is their entry point.
 */
export function registerHiddenWarningCommands(registry: CommandRegistry): void {
  const warningOf = (ctx: CommandContext, args: CommandArgs | undefined, hiddenSide: boolean): Diagnostic | undefined => {
    const id = diagnosticIdArg(args);
    if (id === null) return undefined;
    const slice = ctx.store.getState().diagnostics;
    return (hiddenSide ? slice.hiddenItems : slice.items).find((d) => d.id === id && d.category === "warning");
  };
  const canHide = (ctx: CommandContext, args?: CommandArgs) => ctx.workspace?.projects.activeProjectId != null && warningOf(ctx, args, false) !== undefined;
  const canUnhide = (ctx: CommandContext, args?: CommandArgs) => ctx.workspace?.projects.activeProjectId != null && warningOf(ctx, args, true) !== undefined;
  registry.register({
    id: "problems.hideWarning",
    title: "Hide This Warning",
    category: "View",
    hidden: true,
    when: canHide,
    run: async (ctx, args) => {
      const d = warningOf(ctx, args, false);
      if (d === undefined) return;
      await saveRules(ctx, (r) => ({ ...r, fingerprints: [...new Set([...r.fingerprints, hiddenKeyOf(d)])] }));
    },
  });
  registry.register({
    id: "problems.hideWarningCode",
    title: "Hide All Warnings With This Code",
    category: "View",
    hidden: true,
    when: (ctx, args) => canHide(ctx, args) && warningOf(ctx, args, false)?.code !== undefined,
    run: async (ctx, args) => {
      const code = warningOf(ctx, args, false)?.code;
      if (code === undefined) return;
      await saveRules(ctx, (r) => ({ ...r, codes: [...new Set([...r.codes, code])] }));
    },
  });
  registry.register({
    id: "problems.unhideWarning",
    title: "Show This Warning Again",
    category: "View",
    hidden: true,
    when: canUnhide,
    run: async (ctx, args) => {
      const d = warningOf(ctx, args, true);
      if (d === undefined) return;
      const key = hiddenKeyOf(d);
      // A warning hidden by its code is shown again by removing the code, which also shows its siblings.
      await saveRules(ctx, (r) => ({
        codes: d.code !== undefined ? r.codes.filter((c) => c !== d.code) : r.codes,
        fingerprints: r.fingerprints.filter((f) => f !== key),
      }));
    },
  });
  registry.register({
    id: "problems.unhideAll",
    title: "Show All Hidden Warnings",
    category: "View",
    hidden: true,
    when: (ctx) => ctx.workspace?.projects.activeProjectId != null && ctx.store.getState().diagnostics.hiddenItems.length > 0,
    run: async (ctx) => saveRules(ctx, () => ({ codes: [], fingerprints: [] })),
  });
}
