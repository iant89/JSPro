import { useEffect, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { notificationActions, type AppNotification } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { getEditorSession, subscribeEditorSession } from "../Editor/editorSessionRegistry";
import { TOUCH_QUERY } from "../QuickSymbolToolbar/QuickSymbolToolbar";
import { useEditorFocus } from "../QuickSymbolToolbar/useEditorFocus";
import { isQuickSymbolToolbarVisible } from "../QuickSymbolToolbar/visibility";
import styles from "./ToastHost.module.css";

/** Non-error notices disappear on their own; errors stay until dismissed so they cannot be missed. */
export const AUTO_DISMISS_MS = 6000;

function Toast({ item }: { item: AppNotification }) {
  const { store, commands } = useAppServices();
  useEffect(() => {
    if (item.level === "error") return;
    const timer = setTimeout(() => notificationActions.dismiss(store, item.id), AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [store, item.id, item.level]);

  return (
    <div className={`${styles.toast} ${styles[item.level]}`} role={item.level === "error" ? "alert" : "status"}>
      <p className={styles.message}>{item.message}</p>
      {item.action !== undefined && (
        <button
          type="button"
          className={styles.action}
          onClick={() => {
            void commands.execute(item.action!.commandId);
            notificationActions.dismiss(store, item.id);
          }}
        >
          {item.action.label}
        </button>
      )}
      <button
        type="button"
        className={styles.dismiss}
        aria-label="Dismiss notification"
        onClick={() => notificationActions.dismiss(store, item.id)}
      >
        <X size={20} aria-hidden="true" />
      </button>
    </div>
  );
}

export function ToastHost() {
  const items = useStoreSelector((s) => s.notifications.items);
  // Same inputs as the Quick-Symbol Toolbar, so the toasts lift exactly when the toolbar is drawn.
  const toolbarVisibility = useStoreSelector((s) => s.settings.quickSymbolToolbar);
  const touch = useMediaQuery(TOUCH_QUERY);
  const session = useSyncExternalStore(subscribeEditorSession, getEditorSession, () => null);
  const focused = useEditorFocus(session?.view ?? null);
  const toolbarShown = isQuickSymbolToolbarVisible(toolbarVisibility, touch, focused);

  if (items.length === 0) return null;
  const hostClass = toolbarShown ? `${styles.host} ${styles.aboveToolbar}` : styles.host;
  return (
    <div className={hostClass} aria-label="Notifications">
      {items.map((item) => (
        <Toast key={item.id} item={item} />
      ))}
    </div>
  );
}
