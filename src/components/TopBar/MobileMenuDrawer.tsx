import { X } from "lucide-react";
import { uiActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { Drawer } from "../Drawer/Drawer";
import { buildMenuModel } from "./menuModel";
import styles from "./MobileMenuDrawer.module.css";

/** Slide-over listing every registry command by category. Open state is `ui.mobileMenuOpen`. */
export function MobileMenuDrawer() {
  const { store, commands } = useAppServices();
  const open = useStoreSelector((s) => s.ui.mobileMenuOpen);
  if (!open) return null;
  const menus = buildMenuModel(commands);
  const close = () => uiActions.setMobileMenuOpen(store, false);

  return (
    <Drawer side="right" label="Menu" onClose={close}>
      <header className={styles.header}>
        <h2 className={styles.title}>MENU</h2>
        <button type="button" className={styles.iconButton} aria-label="Close menu" onClick={close}>
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className={styles.body} data-scroll-container>
        {menus.map((menu) => (
          <section key={menu.category} className={styles.group} aria-label={menu.category}>
            <h3 className={styles.groupTitle}>{menu.category}</h3>
            {menu.items.map((item) => (
              <button
                key={item.id}
                type="button"
                className={styles.item}
                disabled={!item.enabled}
                onClick={() => {
                  // Close first so commands that open another slide-over are not undone.
                  close();
                  void commands.execute(item.id);
                }}
              >
                {item.title}
              </button>
            ))}
          </section>
        ))}
      </div>
    </Drawer>
  );
}
