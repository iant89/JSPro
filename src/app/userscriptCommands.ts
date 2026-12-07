import type { CommandRegistry } from "./commands";

/**
 * Userscript Editor commands (P6-02 owns the body). Registered once from `registerCoreCommands`.
 * Empty in the P6-04 scaffold: no command is registered until its feature ships.
 */
export function registerUserscriptCommands(_registry: CommandRegistry): void {}
