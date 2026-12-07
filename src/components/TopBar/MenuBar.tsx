import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { useAppServices } from "../../app/StoreContext";
import { CommandIcon } from "../icons/commandIcons";
import { formatShortcut } from "../../utils/shortcuts";
import { buildMenuModel, type MenuEntryModel } from "./menuModel";
import styles from "./TopBar.module.css";

/** Panel address: the category, then submenu ids, joined with "/". Open state is the path of open panels. */
type OpenPath = readonly string[];

const keyOf = (path: OpenPath) => path.join("/");
const isPrefix = (prefix: OpenPath, path: OpenPath) => prefix.every((p, i) => path[i] === p);

/** Desktop menu bar generated from the command registry: nested submenus open on hover, click or ArrowRight. */
export function MenuBar() {
  const { commands } = useAppServices();
  const [openPath, setOpenPath] = useState<OpenPath>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const menus = buildMenuModel(commands);
  const openCategory = openPath[0] ?? null;

  useEffect(() => {
    if (openCategory === null) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) setOpenPath([]);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [openCategory]);

  const panelItems = (path: OpenPath): HTMLElement[] => {
    const key = keyOf(path);
    const panel = [...(rootRef.current?.querySelectorAll<HTMLElement>("[data-menu-panel]") ?? [])].find(
      (p) => p.dataset["menuPanel"] === key,
    );
    if (panel === undefined) return [];
    return [...panel.querySelectorAll<HTMLElement>('[role="menuitem"]')].filter(
      (el) => el.closest('[role="menu"]') === panel && !(el as HTMLButtonElement).disabled,
    );
  };

  const focusItem = (path: OpenPath, which: "first" | "last" | "next" | "prev") => {
    const items = panelItems(path);
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    let index = 0;
    if (which === "last") index = items.length - 1;
    else if (which === "next") index = (current + 1) % items.length;
    else if (which === "prev") index = (current - 1 + items.length) % items.length;
    items[index]?.focus();
  };

  const focusOnOpen = (path: OpenPath, which: "first" | "last") => {
    requestAnimationFrame(() => focusItem(path, which));
  };

  const focusTrigger = (path: OpenPath) => {
    const key = keyOf(path);
    [...(rootRef.current?.querySelectorAll<HTMLElement>("[data-menu-trigger]") ?? [])]
      .find((t) => t.dataset["menuTrigger"] === key)
      ?.focus();
  };

  const moveMenu = (from: string, delta: 1 | -1) => {
    const i = menus.findIndex((m) => m.category === from);
    const target = menus[(i + delta + menus.length) % menus.length];
    if (target === undefined) return;
    setOpenPath([target.category]);
    focusOnOpen([target.category], "first");
  };

  const onButtonKeyDown = (event: KeyboardEvent<HTMLButtonElement>, category: string) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpenPath([category]);
      focusOnOpen([category], event.key === "ArrowDown" ? "first" : "last");
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      moveMenu(category, 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      moveMenu(category, -1);
    } else if (event.key === "Escape") {
      setOpenPath([]);
    }
  };

  /** `path` is the panel the focused item lives in; `submenuId` is set when the item opens a submenu. */
  const onItemKeyDown = (event: KeyboardEvent<HTMLElement>, path: OpenPath, submenuId: string | null) => {
    const category = path[0] ?? "";
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusItem(path, "next");
        break;
      case "ArrowUp":
        event.preventDefault();
        focusItem(path, "prev");
        break;
      case "Home":
        event.preventDefault();
        focusItem(path, "first");
        break;
      case "End":
        event.preventDefault();
        focusItem(path, "last");
        break;
      case "ArrowRight":
        event.preventDefault();
        if (submenuId !== null) {
          const child = [...path, submenuId];
          setOpenPath(child);
          focusOnOpen(child, "first");
        } else if (path.length === 1) {
          moveMenu(category, 1);
        }
        break;
      case "ArrowLeft":
        event.preventDefault();
        if (path.length > 1) {
          setOpenPath(path.slice(0, -1));
          focusTrigger(path);
        } else {
          moveMenu(category, -1);
        }
        break;
      case "Escape":
        event.preventDefault();
        if (path.length > 1) {
          setOpenPath(path.slice(0, -1));
          focusTrigger(path);
        } else {
          setOpenPath([]);
          focusTrigger(path);
        }
        break;
      case "Tab":
        setOpenPath([]);
        break;
      default:
    }
  };

  const renderEntries = (entries: MenuEntryModel[], path: OpenPath) =>
    entries.map((entry) => {
      if (entry.kind === "separator") {
        return <div key={entry.id} role="separator" className={styles.separator} />;
      }
      if (entry.kind === "submenu") {
        const child = [...path, entry.id];
        const isOpen = isPrefix(child, openPath);
        return (
          <div key={entry.id} className={styles.submenuWrap}>
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              disabled={!entry.enabled}
              data-menu-trigger={keyOf(child)}
              className={`${styles.dropdownItem} ${isOpen ? styles.dropdownItemOpen : ""}`}
              onKeyDown={(e) => onItemKeyDown(e, path, entry.id)}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse" && entry.enabled) setOpenPath(child);
              }}
              // Always opens: a mouse hover has already opened it, and a toggle would immediately close it again.
              onClick={() => setOpenPath(child)}
            >
              <span className={styles.itemLabel}>
                <CommandIcon id={`submenu:${entry.id}`} />
                {entry.title}
              </span>
              <ChevronRight size={16} aria-hidden="true" className={styles.chevron} />
            </button>
            {isOpen && (
              <SubmenuPanel path={child} label={entry.title}>
                {renderEntries(entry.entries, child)}
              </SubmenuPanel>
            )}
          </div>
        );
      }
      return (
        <button
          key={entry.id}
          type="button"
          role="menuitem"
          disabled={!entry.enabled}
          className={styles.dropdownItem}
          onKeyDown={(e) => onItemKeyDown(e, path, null)}
          onPointerEnter={(e) => {
            // Hovering a plain item closes any submenu opened from the same panel.
            if (e.pointerType === "mouse" && openPath.length > path.length) setOpenPath(path);
          }}
          onClick={() => {
            setOpenPath([]);
            void commands.execute(entry.id);
          }}
        >
          <span className={styles.itemLabel}>
            <CommandIcon id={entry.id} />
            {entry.title}
          </span>
          {entry.shortcut !== undefined && <span className={styles.shortcut}>{formatShortcut(entry.shortcut)}</span>}
        </button>
      );
    });

  if (menus.length === 0) return null;

  return (
    <div ref={rootRef} role="menubar" aria-label="Application menu" className={styles.menuBar}>
      {menus.map((menu) => {
        const isOpen = openCategory === menu.category;
        const path = [menu.category];
        return (
          <div key={menu.category} className={styles.menuWrap}>
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              data-menu-trigger={menu.category}
              className={`${styles.menuButton} ${isOpen ? styles.menuButtonOpen : ""}`}
              onClick={() => setOpenPath(isOpen ? [] : path)}
              onPointerEnter={() => {
                if (openCategory !== null && !isOpen) setOpenPath(path);
              }}
              onKeyDown={(e) => onButtonKeyDown(e, menu.category)}
            >
              {menu.label}
            </button>
            {isOpen && (
              <div
                role="menu"
                aria-label={menu.label}
                data-menu-panel={keyOf(path)}
                className={styles.dropdown}
              >
                {renderEntries(menu.entries, path)}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function SubmenuPanel({ path, label, children }: { path: OpenPath; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [flip, setFlip] = useState(false);
  // Open to the left when the panel would overflow the right edge of the viewport.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el !== null && el.getBoundingClientRect().right > window.innerWidth) setFlip(true);
  }, []);
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      data-menu-panel={keyOf(path)}
      className={`${styles.dropdown} ${styles.submenu} ${flip ? styles.submenuFlip : ""}`}
    >
      {children}
    </div>
  );
}
