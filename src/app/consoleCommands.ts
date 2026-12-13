import type { CommandArgs, CommandRegistry } from "./commands";
import type { ConsoleEntry } from "../types/execution";
import { consoleActions, notificationActions, settingsActions } from "./appStore";
import { entryJson, entryText } from "../components/BottomDock/tabs/consoleModel";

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
  registry.register({
    id: "console.copyEntry",
    title: "Copy Console Line",
    category: "Edit",
    hidden: true,
    when: ({ store }, args) => findEntry(store.getState().console.entries, args) !== undefined,
    run: async ({ store }, args) => {
      const entry = findEntry(store.getState().console.entries, args);
      if (entry === undefined) return;
      try {
        await navigator.clipboard.writeText(entryText(entry));
      } catch {
        notificationActions.push(store, "warning", "The browser blocked clipboard access, so nothing was copied.");
      }
    },
  });
  registry.register({
    id: "console.copyJson",
    title: "Copy Console JSON",
    category: "Edit",
    hidden: true,
    when: ({ store }, args) => {
      const entry = findEntry(store.getState().console.entries, args);
      return entry !== undefined && entryJson(entry) !== null;
    },
    run: async ({ store }, args) => {
      const entry = findEntry(store.getState().console.entries, args);
      const json = entry === undefined ? null : entryJson(entry);
      if (json === null) return;
      try {
        await navigator.clipboard.writeText(json);
        notificationActions.push(store, "info", "Copied JSON.");
      } catch {
        notificationActions.push(store, "warning", "The browser blocked clipboard access, so nothing was copied.");
      }
    },
  });
}

function findEntry(entries: readonly ConsoleEntry[], args: CommandArgs | undefined): ConsoleEntry | undefined {
  const id = args?.["entryId"];
  return typeof id === "string" ? entries.find((e) => String(e.id) === id) : undefined;
}
