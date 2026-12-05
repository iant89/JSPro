import type { CommandRegistry } from "./commands";

/**
 * Run and Stop. Both are disabled (never shown as working while broken) when there is nothing to
 * run or nothing to stop. They are absent from the context in tests that do not wire a service.
 */
export function registerRunCommands(registry: CommandRegistry): void {
  registry.register({
    id: "run.run",
    title: "Run",
    category: "Debug",
    shortcut: "F5",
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
    when: ({ execution }) => execution?.canStop() ?? false,
    run: ({ execution }) => {
      execution?.stop();
    },
  });
}
