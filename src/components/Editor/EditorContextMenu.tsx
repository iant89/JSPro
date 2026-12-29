import { useAppServices } from "../../app/StoreContext";
import { ContextMenu, type ContextMenuEntry } from "../ContextMenu/ContextMenu";
import type { ContextMenuPosition } from "../ContextMenu/useContextMenu";

/** Command ids in menu order; `null` is a separator. Every entry dispatches through the command registry. */
const LAYOUT: readonly (string | null)[] = [
  "edit.cut",
  "edit.copy",
  "edit.paste",
  null,
  "edit.selectAll",
  null,
  "edit.undo",
  "edit.redo",
  null,
  "edit.find",
  "edit.replace",
  null,
  "edit.formatDocument",
  "edit.foldAtCursor",
  "edit.unfoldAtCursor",
  "edit.foldAll",
  "edit.unfoldAll",
];

/** Right-click / long-press menu for the code editor. Enabled state is read when it opens. */
export function EditorContextMenu({ position, onClose }: { position: ContextMenuPosition | null; onClose: () => void }) {
  const { commands } = useAppServices();
  const entries: ContextMenuEntry[] = [];
  if (position !== null) {
    LAYOUT.forEach((id, i) => {
      if (id === null) {
        entries.push({ kind: "separator", id: `sep-${i}` });
        return;
      }
      const command = commands.get(id);
      if (command === undefined) return;
      entries.push({
        kind: "item",
        id,
        label: command.title,
        icon: id,
        ...(command.shortcut !== undefined ? { shortcut: command.shortcut } : {}),
        disabled: !commands.isEnabled(id),
        onSelect: () => void commands.execute(id),
      });
    });
  }
  return <ContextMenu position={position} entries={entries} label="Editor" onClose={onClose} />;
}
