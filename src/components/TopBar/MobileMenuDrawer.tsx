import { useEffect, useState } from "react";
import { ChevronRight, X } from "lucide-react";
import { uiActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { CommandIcon } from "../icons/commandIcons";
import { Drawer } from "../Drawer/Drawer";
import { buildMenuModel, type MenuEntryModel } from "./menuModel";
import styles from "./MobileMenuDrawer.module.css";

/**
 * Slide-over listing every registry command by category. Submenus are tap-to-expand sections
 * (no hover). Open state is `ui.mobileMenuOpen`.
 */
export function MobileMenuDrawer() {
  const { store, commands } = useAppServices();
  const open = useStoreSelector((s) => s.ui.mobileMenuOpen);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  // Each opening starts with every submenu collapsed.
  useEffect(() => {
    if (!open) setExpanded(new Set());
  }, [open]);
  if (!open) return null;
  const menus = buildMenuModel(commands);
  const close = () => uiActions.setMobileMenuOpen(store, false);

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const renderEntries = (entries: MenuEntryModel[], path: string) =>
    entries.map((entry) => {
      if (entry.kind === "separator") return <div key={entry.id} role="separator" className={styles.separator} />;
      if (entry.kind === "submenu") {
        const key = `${path}/${entry.id}`;
        const isOpen = expanded.has(key);
        return (
          <div key={key} className={styles.submenu}>
            <button
              type="button"
              className={`${styles.item} ${styles.submenuTrigger}`}
              aria-expanded={isOpen}
              disabled={!entry.enabled}
              onClick={() => toggle(key)}
            >
              <span className={styles.itemLabel}>
                <CommandIcon id={`submenu:${entry.id}`} size={18} />
                {entry.title}
              </span>
              <ChevronRight size={18} aria-hidden="true" className={isOpen ? styles.chevronOpen : styles.chevron} />
            </button>
            {isOpen && (
              <div role="group" aria-label={entry.title} className={styles.submenuBody}>
                {renderEntries(entry.entries, key)}
              </div>
            )}
          </div>
        );
      }
      return (
        <button
          key={entry.id}
          type="button"
          className={styles.item}
          disabled={!entry.enabled}
          onClick={() => {
            // Close first so commands that open another slide-over are not undone.
            close();
            void commands.execute(entry.id);
          }}
        >
          <span className={styles.itemLabel}>
            <CommandIcon id={entry.id} size={18} />
            {entry.title}
          </span>
        </button>
      );
    });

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
          <section key={menu.category} className={styles.group} aria-label={menu.label}>
            <h3 className={styles.groupTitle}>{menu.label}</h3>
            {renderEntries(menu.entries, menu.category)}
          </section>
        ))}
      </div>
    </Drawer>
  );
}
