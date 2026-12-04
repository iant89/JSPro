import type { ReactNode } from "react";
import { useAppServices } from "../../app/StoreContext";
import styles from "./TopBar.module.css";

export interface CommandButtonProps {
  commandId: string;
  icon: ReactNode;
  /** Reflects toggle state for assistive tech. */
  pressed?: boolean;
}

/** Icon button bound to a registry command. Renders nothing if the command does not exist. */
export function CommandButton({ commandId, icon, pressed }: CommandButtonProps) {
  const { commands } = useAppServices();
  const command = commands.get(commandId);
  if (command === undefined) return null;
  return (
    <button
      type="button"
      className={styles.iconButton}
      aria-label={command.title}
      aria-pressed={pressed}
      disabled={!commands.isEnabled(commandId)}
      onClick={() => void commands.execute(commandId)}
    >
      {icon}
    </button>
  );
}
