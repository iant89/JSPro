import { useEffect } from "react";
import { matchesShortcut } from "../utils/shortcuts";
import { useAppServices } from "./StoreContext";

/** Global shortcut dispatcher: any registry command with a matching `shortcut` is executed. */
export function useKeybindings(target: Window = window): void {
  const { commands } = useAppServices();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      for (const command of commands.list()) {
        if (command.shortcut === undefined || !matchesShortcut(event, command.shortcut)) continue;
        if (command.blockedInDialogs === true && document.querySelector('[aria-modal="true"]') !== null) return;
        if (!commands.isEnabled(command.id)) {
          if (command.claimShortcut === true) event.preventDefault();
          return;
        }
        event.preventDefault();
        void commands.execute(command.id);
        return;
      }
    };
    target.addEventListener("keydown", onKeyDown);
    return () => {
      target.removeEventListener("keydown", onKeyDown);
    };
  }, [commands, target]);
}
