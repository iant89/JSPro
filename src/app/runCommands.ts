import type { CommandRegistry } from "./commands";

/**
 * Run and Stop. Run is disabled only while a run is busy; with no resolvable entry it stays enabled and fails
 * visibly with the reason. Stop is disabled when there is nothing to stop. They are absent from the context in tests that do not wire a service.
 */
export function registerRunCommands(registry: CommandRegistry): void {
  registry.register({
    id: "run.run",
    title: "Run",
    category: "Debug",
    shortcut: "F5",
    // F5 must never reload the page, even while a run is busy.
    claimShortcut: true,
    when: ({ execution }) => execution?.canRun() ?? false,
    run: async ({ execution }) => {
      await execution?.run();
    },
  });
  registry.register({
    id: "run.stop",
    title: "Stop",
    category: "Debug",
    shortcut: "Shift+F5",
    claimShortcut: true,
    when: ({ execution }) => execution?.canStop() ?? false,
    run: ({ execution }) => {
      execution?.stop();
    },
  });
}
