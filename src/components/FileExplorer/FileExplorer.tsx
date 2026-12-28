import {
  ChevronDown,
  ChevronRight,
  File as FileIcon,
  FilePlus,
  Folder,
  FolderPlus,
  MoreHorizontal,
  PanelLeftClose,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { explorerActions, type NodeMeta } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import type { FileId } from "../../types/ids";
import styles from "./FileExplorer.module.css";

const LONG_PRESS_MS = 500;
const MOVE_TOLERANCE_PX = 10;

interface Row {
  node: NodeMeta;
  depth: number;
}

/** Depth-first rows for the visible part of the tree: folders before files, each sorted by name. */
function buildRows(nodes: readonly NodeMeta[], expanded: ReadonlySet<FileId>): Row[] {
  const byParent = new Map<FileId | null, NodeMeta[]>();
  for (const n of nodes) {
    const list = byParent.get(n.parentId);
    if (list === undefined) byParent.set(n.parentId, [n]);
    else list.push(n);
  }
  const rows: Row[] = [];
  const walk = (parent: FileId | null, depth: number) => {
    const children = (byParent.get(parent) ?? []).slice().sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });
    for (const node of children) {
      rows.push({ node, depth });
      if (node.kind === "folder" && expanded.has(node.id)) walk(node.id, depth + 1);
    }
  };
  walk(null, 0);
  return rows;
}

type MenuCommand = { id: string; label: string; danger?: boolean };

function menuFor(node: NodeMeta): MenuCommand[] {
  const items: MenuCommand[] = [];
  if (node.kind === "folder") {
    items.push({ id: "file.newFile", label: "New File" }, { id: "file.newFolder", label: "New Folder" });
  }
  items.push({ id: "file.rename", label: "Rename" }, { id: "file.delete", label: "Delete", danger: true });
  return items;
}

/** Explorer panel: the project tree with create, rename and delete through ⋯ and long-press menus. */
export function FileExplorer() {
  const { store, commands } = useAppServices();
  const nodes = useStoreSelector((s) => s.projects.nodes);
  const ready = useStoreSelector((s) => s.projects.ready);
  const startupError = useStoreSelector((s) => s.projects.startupError);
  const activeProjectId = useStoreSelector((s) => s.workspace.activeProjectId);
  const projectName = useStoreSelector((s) => s.projects.list.find((p) => p.id === s.workspace.activeProjectId)?.name);
  const activeFileId = useStoreSelector((s) => s.workspace.activeFileId);
  const dirtyFileIds = useStoreSelector((s) => s.workspace.dirtyFileIds);
  const selectedId = useStoreSelector((s) => s.explorer.selectedId);
  const [expanded, setExpanded] = useState<ReadonlySet<FileId>>(() => new Set());
  const [menuId, setMenuId] = useState<FileId | null>(null);
  const menuOpener = useRef<HTMLElement | null>(null);

  // Keep the selected item visible: expand every folder above it.
  useEffect(() => {
    if (selectedId === null) return;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const missing: FileId[] = [];
    for (let p = byId.get(selectedId)?.parentId ?? null; p !== null; p = byId.get(p)?.parentId ?? null) {
      if (!expanded.has(p)) missing.push(p);
    }
    if (missing.length > 0) setExpanded((prev) => new Set([...prev, ...missing]));
  }, [selectedId, nodes, expanded]);

  // A selection that no longer exists (deleted, project switched) falls back to the project root.
  useEffect(() => {
    if (selectedId !== null && !nodes.some((n) => n.id === selectedId)) explorerActions.select(store, null);
  }, [store, nodes, selectedId]);

  const rows = useMemo(() => buildRows(nodes, expanded), [nodes, expanded]);
  const selectedNode = rows.find((r) => r.node.id === selectedId)?.node;
  const menuNode = menuId === null ? undefined : nodes.find((n) => n.id === menuId);

  // The ⋯ button follows the tree in the DOM (Tab order), but sits beside the selected row on screen.
  const treeRef = useRef<HTMLDivElement>(null);
  const [moreTop, setMoreTop] = useState(0);
  useLayoutEffect(() => {
    const row = treeRef.current?.querySelector<HTMLElement>('[role="treeitem"][aria-selected="true"]');
    if (row) setMoreTop(row.offsetTop);
  }, [selectedId, rows]);

  const toggle = useCallback((id: FileId) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);

  const activate = useCallback(
    (node: NodeMeta) => {
      explorerActions.select(store, node.id);
      if (node.kind === "folder") toggle(node.id);
      else {
        void commands.execute("editor.openFile", { fileId: node.id });
      }
    },
    [store, commands, toggle],
  );

  const openMenu = useCallback((node: NodeMeta, opener: HTMLElement | null) => {
    menuOpener.current = opener;
    setMenuId(node.id);
  }, []);

  const closeMenu = useCallback(() => {
    setMenuId(null);
    const opener = menuOpener.current;
    if (opener !== null && opener.isConnected) opener.focus({ preventScroll: true });
  }, []);

  const runMenuCommand = (node: NodeMeta, commandId: string) => {
    explorerActions.select(store, node.id);
    if (node.kind === "folder" && (commandId === "file.newFile" || commandId === "file.newFolder")) {
      setExpanded((prev) => new Set(prev).add(node.id));
    }
    setMenuId(null);
    void commands.execute(commandId);
  };

  const hasProject = activeProjectId !== null;
  const runHeader = (commandId: string) => {
    // Header buttons act on the selection (folder or the selected file's folder), else the root.
    void commands.execute(commandId);
  };

  return (
    <section className={styles.panel} aria-labelledby="explorer-title">
      <header className={styles.header}>
        <h2 id="explorer-title" className={styles.title}>
          EXPLORER
        </h2>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="New File"
            disabled={!hasProject || !commands.isEnabled("file.newFile")}
            onClick={() => runHeader("file.newFile")}
          >
            <FilePlus size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="New Folder"
            disabled={!hasProject || !commands.isEnabled("file.newFolder")}
            onClick={() => runHeader("file.newFolder")}
          >
            <FolderPlus size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Close Explorer"
            onClick={() => void commands.execute("view.toggleExplorer")}
          >
            <PanelLeftClose size={20} aria-hidden="true" />
          </button>
        </div>
      </header>
      {commands.get("project.open") !== undefined && projectName !== undefined && (
        <button
          type="button"
          className={styles.projectButton}
          aria-label={`Project: ${projectName}. Switch project`}
          disabled={!commands.isEnabled("project.open")}
          onClick={() => void commands.execute("project.open")}
        >
          <span className={styles.projectName}>{projectName}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      )}
      <div className={styles.body} data-scroll-container>
        {startupError !== null ? (
          <p className={styles.empty}>{startupError}</p>
        ) : !ready ? (
          <p className={styles.empty}>Opening project…</p>
        ) : rows.length === 0 ? (
          <p className={styles.empty}>No files yet. Tap New File to create one.</p>
        ) : (
          <div className={styles.tree} ref={treeRef}>
            {/* The tree holds only treeitems (ARIA). One ⋯ button after it acts on the selected row (tap a row to select it). */}
            <div className={styles.treeItems} role="tree" aria-label="Project files">
              {rows.map(({ node, depth }) => (
                <TreeRow
                  key={node.id}
                  node={node}
                  depth={depth}
                  expanded={node.kind === "folder" && expanded.has(node.id)}
                  selected={selectedId === node.id}
                  current={activeFileId === node.id}
                  dirty={dirtyFileIds.includes(node.id)}
                  onActivate={activate}
                  onOpenMenu={openMenu}
                />
              ))}
            </div>
            {selectedNode !== undefined ? (
              <button
                type="button"
                className={styles.more}
                data-selected="true"
                style={{ top: moreTop }}
                aria-label={`Actions for ${selectedNode.name}`}
                aria-haspopup="menu"
                onClick={(event) => openMenu(selectedNode, event.currentTarget)}
              >
                <MoreHorizontal size={18} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        )}
      </div>
      {menuNode !== undefined && (
        <ActionMenu node={menuNode} onClose={closeMenu} onRun={(commandId) => runMenuCommand(menuNode, commandId)} />
      )}
    </section>
  );
}

interface TreeRowProps {
  node: NodeMeta;
  depth: number;
  expanded: boolean;
  selected: boolean;
  current: boolean;
  /** The file has changes not yet saved (the same `*` mark as its tab). */
  dirty: boolean;
  onActivate: (node: NodeMeta) => void;
  onOpenMenu: (node: NodeMeta, opener: HTMLElement | null) => void;
}

function TreeRow({ node, depth, expanded, selected, current, dirty, onActivate, onOpenMenu }: TreeRowProps) {
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const longPressed = useRef(false);
  const mainRef = useRef<HTMLButtonElement>(null);

  const cancelPress = () => {
    if (press.current !== null) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => cancelPress, []);

  // Never preventDefault here: on iOS it can swallow the click and blocks scrolling.
  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    longPressed.current = false;
    cancelPress();
    press.current = {
      x: event.clientX,
      y: event.clientY,
      timer: window.setTimeout(() => {
        press.current = null;
        longPressed.current = true;
        onOpenMenu(node, mainRef.current);
      }, LONG_PRESS_MS),
    };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (p !== null && Math.hypot(event.clientX - p.x, event.clientY - p.y) > MOVE_TOLERANCE_PX) cancelPress();
  };

  return (
    <button
      ref={mainRef}
      type="button"
      role="treeitem"
      aria-level={depth + 1}
      aria-selected={selected}
      aria-expanded={node.kind === "folder" ? expanded : undefined}
      className={`${styles.main} ${current ? styles.current : ""}`}
      data-selected={selected}
      style={{
        paddingLeft: `calc(var(--space-2) + ${depth} * var(--space-4))`,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={cancelPress}
      onPointerCancel={cancelPress}
      onPointerLeave={cancelPress}
      onContextMenu={(event) => {
        // Right-click, and the long-press gesture on Android.
        event.preventDefault();
        cancelPress();
        longPressed.current = true;
        onOpenMenu(node, mainRef.current);
      }}
      onClick={() => {
        if (longPressed.current) {
          longPressed.current = false;
          return;
        }
        onActivate(node);
      }}
    >
      {node.kind === "folder" ? (
        expanded ? (
          <ChevronDown size={16} aria-hidden="true" />
        ) : (
          <ChevronRight size={16} aria-hidden="true" />
        )
      ) : (
        <span className={styles.chevronSpace} aria-hidden="true" />
      )}
      {node.kind === "folder" ? <Folder size={16} aria-hidden="true" /> : <FileIcon size={16} aria-hidden="true" />}
      <span className={styles.name}>{node.name}</span>
      {dirty && node.kind === "file" ? (
        <span className={styles.dirty} aria-hidden="true" data-dirty="true">
          *
        </span>
      ) : null}
    </button>
  );
}

interface ActionMenuProps {
  node: NodeMeta;
  onClose: () => void;
  onRun: (commandId: string) => void;
}

/** Bottom sheet inside the Explorer: large targets, scrim tap and Escape close it. */
function ActionMenu({ node, onClose, onRun }: ActionMenuProps) {
  const firstRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    firstRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  const items = menuFor(node);
  return (
    <div className={styles.menuLayer}>
      <div className={styles.menuScrim} data-testid="explorer-menu-scrim" aria-hidden="true" onClick={onClose} />
      <div role="menu" aria-label={`Actions for ${node.name}`} className={styles.menu}>
        <p className={styles.menuTitle}>{node.name}</p>
        {items.map((item, i) => (
          <button
            key={item.id}
            ref={i === 0 ? firstRef : undefined}
            type="button"
            role="menuitem"
            className={`${styles.menuItem} ${item.danger ? styles.danger : ""}`}
            onClick={() => onRun(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}
