import { notificationActions } from "./appStore";
import type { CommandRegistry } from "./commands";
import { getEditorSession } from "../components/Editor/editorSessionRegistry";
import { getCompilerClient } from "../services/diagnostics/compilerRegistry";
import { CompilerError } from "../services/diagnostics/CompilerClient";
import { isFormattable } from "../services/diagnostics/formattable";

/** Edit menu: Format Document. The formatting itself runs in the Compiler worker. */
export function registerFormatCommands(registry: CommandRegistry): void {
  registry.register({
    id: "edit.formatDocument",
    title: "Format Document",
    category: "Edit",
    shortcut: "Alt+Shift+F",
    when: () => {
      const name = getEditorSession()?.activeFileName();
      return name !== null && name !== undefined && isFormattable(name) && getCompilerClient() !== null;
    },
    run: async ({ store }) => {
      const session = getEditorSession();
      const client = getCompilerClient();
      const id = session?.activeFileId ?? null;
      const name = session?.activeFileName() ?? null;
      if (session === null || client === null || id === null || name === null) return;
      // Read from the editor, not the store: it holds the latest keystrokes.
      const original = session.activeText();
      try {
        const formatted = await client.format({ fileId: id, path: name, content: original }, store.getState().settings.tabSize);
        if (!session.replaceIfUnchanged(id, original, formatted)) {
          notificationActions.push(store, "warning", "The file changed while formatting, so nothing was applied. Try again.");
        } else {
          session.view.focus();
        }
      } catch (error) {
        notificationActions.push(
          store,
          "error",
          error instanceof CompilerError ? error.message : "Format Document failed.",
        );
      }
    },
  });
}
