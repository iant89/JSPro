import type { CommandArgs, CommandContext, CommandRegistry } from "./commands";
import { prepareReveal } from "./revealLocation";
import { statementsActions, statementsOfFile, stepTarget, type StatementStep } from "./slices/statements";

function statementIdArg(args: CommandArgs | undefined): string | null {
  const id = args?.["statementId"];
  return typeof id === "string" && id !== "" ? id : null;
}

const STEPS: ReadonlyArray<[StatementStep, string]> = [
  ["first", "First Statement"],
  ["previous", "Previous Statement"],
  ["next", "Next Statement"],
  ["last", "Last Statement"],
];

/**
 * Statements tab commands. They act on the active file's statements, show the statement in the
 * editor and mark it active. `statements.goTo` takes a `statementId`; the rest take none. All are
 * invoked by the tab's controls, so none is listed in menus.
 */
export function registerStatementCommands(registry: CommandRegistry): void {
  registry.register({
    id: "statements.goTo",
    title: "Go to Statement",
    category: "View",
    hidden: true,
    when: (ctx, args) => {
      const id = statementIdArg(args);
      return ctx.workspace !== undefined && id !== null && ctx.store.getState().statements.items.some((s) => s.id === id);
    },
    run: (ctx, args) => {
      const id = statementIdArg(args);
      if (id === null) return;
      const statement = ctx.store.getState().statements.items.find((s) => s.id === id);
      if (statement === undefined) return;
      if (!prepareReveal(ctx, statement.fileId)) return;
      statementsActions.requestFocus(ctx.store, id);
    },
  });
  for (const [step, title] of STEPS) {
    const target = (ctx: CommandContext) => {
      const { statements, workspace } = ctx.store.getState();
      return stepTarget(statementsOfFile(statements.items, workspace.activeFileId), statements.activeId, step);
    };
    registry.register({
      id: `statements.${step}`,
      title,
      category: "View",
      hidden: true,
      when: (ctx) => ctx.workspace !== undefined && target(ctx) !== null,
      run: (ctx) => {
        const next = target(ctx);
        if (next === null) return;
        if (!prepareReveal(ctx, next.fileId)) return;
        statementsActions.requestFocus(ctx.store, next.id);
      },
    });
  }
}
