import { useEffect } from "react";
import { X } from "lucide-react";
import { notificationActions, type AppNotification } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import styles from "./ToastHost.module.css";

/** Non-error notices disappear on their own; errors stay until dismissed so they cannot be missed. */
export const AUTO_DISMISS_MS = 6000;

function Toast({ item }: { item: AppNotification }) {
  const { store } = useAppServices();
  useEffect(() => {
    if (item.level === "error") return;
    const timer = setTimeout(() => notificationActions.dismiss(store, item.id), AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [store, item.id, item.level]);

  return (
    <div className={`${styles.toast} ${styles[item.level]}`} role={item.level === "error" ? "alert" : "status"}>
      <p className={styles.message}>{item.message}</p>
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
  if (items.length === 0) return null;
  return (
    <div className={styles.host} aria-label="Notifications">
      {items.map((item) => (
        <Toast key={item.id} item={item} />
      ))}
    </div>
  );
}
