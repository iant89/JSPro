import type { CommandRegistry } from "./commands";

/**
 * Project commands (project.new, project.open, project.rename, project.delete). Owned by P6B-03.
 * Empty in P6B-01: nothing is registered yet, so no menu item or button appears.
 */
export function registerProjectCommands(_registry: CommandRegistry): void {
  // Intentionally empty until P6B-03 adds the commands.
}
