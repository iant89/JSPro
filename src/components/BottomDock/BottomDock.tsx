import { ChevronDown, ChevronUp } from "lucide-react";
import { useRef, type ComponentType, type KeyboardEvent } from "react";
import { layoutActions } from "../../app/appStore";
import { dockTabCommandId } from "../../app/commands";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import type { BottomDockTab } from "../../types/settings";
import { ResizeHandle } from "../ResizeHandle/ResizeHandle";
import { ConsoleTab } from "./tabs/ConsoleTab";
import { DebuggerTab } from "./tabs/DebuggerTab";
import { ProblemsTab } from "./tabs/ProblemsTab";
import { StatementsTab } from "./tabs/StatementsTab";
import { TimelineTab } from "./tabs/TimelineTab";
import styles from "./BottomDock.module.css";

/** One tab per file under `tabs/`. Feature tasks replace their tab's placeholder file. */
export const DOCK_TABS: ReadonlyArray<{ id: BottomDockTab; label: string; Panel: ComponentType }> = [
  { id: "console", label: "Console", Panel: ConsoleTab },
  { id: "problems", label: "Problems", Panel: ProblemsTab },
  { id: "statements", label: "Statements", Panel: StatementsTab },
  { id: "debugger", label: "Debugger", Panel: DebuggerTab },
  { id: "timeline", label: "Timeline", Panel: TimelineTab },
];

export const DOCK_MIN_HEIGHT = 120;
export const DOCK_MAX_FRACTION = 0.7;
/** Height of the always-visible tab bar. */
export const DOCK_BAR_HEIGHT = 44;

export type BadgeSeverity = "error" | "warning" | "info";
export interface DockBadge {
  count: number;
  severity: BadgeSeverity;
}

export interface BottomDockProps {
  /** Per-tab badges; rendered only when count > 0. No data source exists yet. */
  badges?: Partial<Record<BottomDockTab, DockBadge>>;
  /** Height the dock may use, in px (the app height). Max dock height is 70% of this. */
  availableHeight: number;
}

export function clampDockHeight(height: number, availableHeight: number): number {
  const max = Math.max(DOCK_MIN_HEIGHT, Math.floor(availableHeight * DOCK_MAX_FRACTION));
  return Math.min(max, Math.max(DOCK_MIN_HEIGHT, Math.round(height)));
}

function badgeText(tab: string, badge: DockBadge): string {
  const noun = badge.severity === "info" ? "message" : badge.severity;
  return `${tab}: ${badge.count} ${noun}${badge.count === 1 ? "" : "s"}`;
}

export function BottomDock({ badges: badgeOverrides, availableHeight }: BottomDockProps) {
  const { store, commands } = useAppServices();
  const counts = useStoreSelector((s) => s.diagnostics.counts);
  // Problems badge: errors if any, else warnings. Info alone is not badged (it would be noise).
  const problemsBadge: DockBadge | undefined =
    counts.error > 0
      ? { count: counts.error, severity: "error" }
      : counts.warning > 0
        ? { count: counts.warning, severity: "warning" }
        : undefined;
  const consoleErrors = useStoreSelector((s) => s.console.errorCount);
  const badges: Partial<Record<BottomDockTab, DockBadge>> = {
    ...(consoleErrors > 0 ? { console: { count: consoleErrors, severity: "error" as const } } : {}),
    ...(problemsBadge === undefined ? {} : { problems: problemsBadge }),
    ...badgeOverrides,
  };
  const open = useStoreSelector((s) => s.layout.dockOpen);
  const activeTab = useStoreSelector((s) => s.layout.dockTab);
  const storedHeight = useStoreSelector((s) => s.layout.dockHeight);
  const tabRefs = useRef(new Map<BottomDockTab, HTMLButtonElement>());

  const height = clampDockHeight(storedHeight, availableHeight);
  const maxHeight = Math.max(DOCK_MIN_HEIGHT, Math.floor(availableHeight * DOCK_MAX_FRACTION));

  const select = (tab: BottomDockTab) => {
    void commands.execute(dockTabCommandId(tab));
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = DOCK_TABS.findIndex((t) => t.id === activeTab);
    let next = -1;
    if (event.key === "ArrowRight") next = (index + 1) % DOCK_TABS.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + DOCK_TABS.length) % DOCK_TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = DOCK_TABS.length - 1;
    if (next < 0) return;
    event.preventDefault();
    const target = DOCK_TABS[next];
    if (target === undefined) return;
    select(target.id);
    tabRefs.current.get(target.id)?.focus();
  };

  const active = DOCK_TABS.find((t) => t.id === activeTab) ?? DOCK_TABS[0];

  return (
    <section
      className={styles.dock}
      aria-label="Bottom dock"
      style={{ height: open ? height : DOCK_BAR_HEIGHT + 1 }}
    >
      {open && (
        <ResizeHandle
          orientation="horizontal"
          invert
          label="Resize bottom dock"
          value={height}
          min={DOCK_MIN_HEIGHT}
          max={maxHeight}
          onChange={(value) => layoutActions.patch(store, { dockHeight: value })}
        />
      )}
      <div className={styles.bar}>
        <div role="tablist" aria-label="Bottom dock tabs" className={styles.tabs} data-scroll-container>
          {DOCK_TABS.map((tab) => {
            const selected = tab.id === activeTab;
            const badge = badges[tab.id];
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  if (el === null) tabRefs.current.delete(tab.id);
                  else tabRefs.current.set(tab.id, el);
                }}
                type="button"
                role="tab"
                id={`dock-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={selected && open ? `dock-panel-${tab.id}` : undefined}
                tabIndex={selected ? 0 : -1}
                className={`${styles.tab} ${selected ? styles.tabActive : ""}`}
                onClick={() => select(tab.id)}
                onKeyDown={onTabKeyDown}
              >
                {tab.label}
                {badge !== undefined && badge.count > 0 && (
                  <span className={`${styles.badge} ${styles[badge.severity]}`} role="img" aria-label={badgeText(tab.label, badge)}>
                    {badge.count > 99 ? "99+" : badge.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className={styles.toggle}
          aria-label={open ? "Collapse bottom dock" : "Expand bottom dock"}
          aria-expanded={open}
          onClick={() => void commands.execute("view.toggleDock")}
        >
          {open ? <ChevronDown size={20} aria-hidden="true" /> : <ChevronUp size={20} aria-hidden="true" />}
        </button>
      </div>
      {open && active !== undefined && (
        <div
          role="tabpanel"
          id={`dock-panel-${active.id}`}
          aria-labelledby={`dock-tab-${active.id}`}
          className={styles.panel}
          data-scroll-container
        >
          <active.Panel />
        </div>
      )}
    </section>
  );
}
