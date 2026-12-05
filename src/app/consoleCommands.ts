import type { CommandRegistry } from "./commands";
import { consoleActions, settingsActions } from "./appStore";

/** Console tab commands. Both are tap-reachable from the tab's toolbar. */
export function registerConsoleCommands(registry: CommandRegistry): void {
  registry.register({
    id: "console.clear",
    title: "Clear Console",
    category: "View",
    when: ({ store }) => {
      const { entries, dropped } = store.getState().console;
      return entries.length > 0 || dropped > 0;
    },
    run: ({ store }) => consoleActions.clear(store),
  });
  registry.register({
    id: "console.togglePreserve",
    title: "Keep Console Between Runs",
    category: "View",
    run: ({ store }) =>
      settingsActions.patch(store, { preserveConsoleBetweenRuns: !store.getState().settings.preserveConsoleBetweenRuns }),
  });
}
