import type { CommandRegistry } from "./commands";

/**
 * Userscript export commands (P6-03 owns the body). Registered once from `registerCoreCommands`.
 * Empty in the P6-04 scaffold: no command is registered until its feature ships.
 */
export function registerUserscriptExportCommands(_registry: CommandRegistry): void {}
