import type { CommandRegistry } from "./commands";
import { whenEditor, withSession } from "./editCommands";

/**
 * Toggle Breakpoint acts on the cursor's line, so it is the full-size path on touch devices and the
 * keyboard path on desktop. It does not focus the editor (that would raise the on-screen keyboard).
 */
export function registerBreakpointCommands(registry: CommandRegistry): void {
  registry.register({
    id: "run.toggleBreakpoint",
    title: "Toggle Breakpoint",
    category: "Debug",
    shortcut: "F9",
    when: whenEditor(),
    run: withSession((s) => {
      s.toggleBreakpointAtCursor();
    }),
  });
}
