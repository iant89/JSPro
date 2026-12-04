import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useAppServices } from "../../app/StoreContext";
import type { CommandCategory } from "../../app/commands";
import { formatShortcut } from "../../utils/shortcuts";
import { buildMenuModel } from "./menuModel";
import styles from "./TopBar.module.css";

/** Desktop menu bar (File Edit View Debug Help) generated from the command registry. */
export function MenuBar() {
  const { commands } = useAppServices();
  const [openMenu, setOpenMenu] = useState<CommandCategory | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menus = buildMenuModel(commands);

  useEffect(() => {
    if (openMenu === null) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) setOpenMenu(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [openMenu]);

  const focusButton = (category: CommandCategory) => {
    rootRef.current?.querySelector<HTMLElement>(`[data-menu-button="${category}"]`)?.focus();
  };

  const focusItem = (category: CommandCategory, which: "first" | "last" | "next" | "prev") => {
    const items = [
      ...(rootRef.current?.querySelectorAll<HTMLElement>(`[data-menu="${category}"] [role="menuitem"]:not(:disabled)`) ?? []),
    ];
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    let index = 0;
    if (which === "last") index = items.length - 1;
    else if (which === "next") index = (current + 1) % items.length;
    else if (which === "prev") index = (current - 1 + items.length) % items.length;
    items[index]?.focus();
  };

  const moveMenu = (from: CommandCategory, delta: 1 | -1) => {
    const i = menus.findIndex((m) => m.category === from);
    const target = menus[(i + delta + menus.length) % menus.length];
    if (target === undefined) return;
    setOpenMenu(target.category);
    requestAnimationFrame(() => focusItem(target.category, "first"));
  };

  const onButtonKeyDown = (event: KeyboardEvent<HTMLButtonElement>, category: CommandCategory) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpenMenu(category);
      requestAnimationFrame(() => focusItem(category, event.key === "ArrowDown" ? "first" : "last"));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      moveMenu(category, 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      moveMenu(category, -1);
    } else if (event.key === "Escape") {
      setOpenMenu(null);
    }
  };

  const onItemKeyDown = (event: KeyboardEvent<HTMLElement>, category: CommandCategory) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusItem(category, "next");
        break;
      case "ArrowUp":
        event.preventDefault();
        focusItem(category, "prev");
        break;
      case "Home":
        event.preventDefault();
        focusItem(category, "first");
        break;
      case "End":
        event.preventDefault();
        focusItem(category, "last");
        break;
      case "ArrowRight":
        event.preventDefault();
        moveMenu(category, 1);
        break;
      case "ArrowLeft":
        event.preventDefault();
        moveMenu(category, -1);
        break;
      case "Escape":
        event.preventDefault();
        setOpenMenu(null);
        focusButton(category);
        break;
      case "Tab":
        setOpenMenu(null);
        break;
      default:
    }
  };

  if (menus.length === 0) return null;

  return (
    <div ref={rootRef} role="menubar" aria-label="Application menu" className={styles.menuBar}>
      {menus.map((menu) => {
        const isOpen = openMenu === menu.category;
        return (
          <div key={menu.category} className={styles.menuWrap}>
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              data-menu-button={menu.category}
              className={`${styles.menuButton} ${isOpen ? styles.menuButtonOpen : ""}`}
              onClick={() => setOpenMenu(isOpen ? null : menu.category)}
              onPointerEnter={() => {
                if (openMenu !== null && !isOpen) setOpenMenu(menu.category);
              }}
              onKeyDown={(e) => onButtonKeyDown(e, menu.category)}
            >
              {menu.category}
            </button>
            {isOpen && (
              <div role="menu" aria-label={menu.category} data-menu={menu.category} className={styles.dropdown}>
                {menu.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    disabled={!item.enabled}
                    className={styles.dropdownItem}
                    onKeyDown={(e) => onItemKeyDown(e, menu.category)}
                    onClick={() => {
                      setOpenMenu(null);
                      void commands.execute(item.id);
                    }}
                  >
                    <span>{item.title}</span>
                    {item.shortcut !== undefined && (
                      <span className={styles.shortcut}>{formatShortcut(item.shortcut)}</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
