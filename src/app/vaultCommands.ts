import type { CommandRegistry } from "./commands";

/**
 * Credential vault commands (vault.manage, vault.unlock, vault.lock) are registered in P6C-04.
 * Nothing is registered yet, so no menu item or shortcut appears in this step.
 */
export function registerVaultCommands(_registry: CommandRegistry): void {}
