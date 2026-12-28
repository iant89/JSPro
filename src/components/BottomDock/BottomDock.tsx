import { ChevronDown, ChevronUp, RotateCw } from "lucide-react";
import { Component, lazy, Suspense, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from "react";
import { layoutActions } from "../../app/appStore";
import { dockTabCommandId } from "../../app/commands";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { DOCK_BAR_HEIGHT, DOCK_MAX_FRACTION, DOCK_MIN_HEIGHT, clampDockHeight } from "../../services/layout/dockFit";
import type { BottomDockTab } from "../../types/settings";
import { ResizeHandle } from "../ResizeHandle/ResizeHandle";
import { ConsoleTab } from "./tabs/ConsoleTab";
import { ProblemsTab } from "./tabs/ProblemsTab";
import { StatementsTab } from "./tabs/StatementsTab";
import styles from "./BottomDock.module.css";
import { ProgressStatus } from "./tabs/ProgressStatus";

// Debugger and Timeline are fetched on first open, which keeps them out of the entry chunk.
const loadDebuggerTab = () => import("./tabs/DebuggerTab").then((m) => ({ default: m.DebuggerTab }));
const loadTimelineTab = () => import("./tabs/TimelineTab").then((m) => ({ default: m.TimelineTab }));
const DebuggerTab = lazy(loadDebuggerTab);
const TimelineTab = lazy(loadTimelineTab);
const LAZY_LOADERS: Partial<Record<BottomDockTab, () => Promise<{ default: ComponentType }>>> = {
  debugger: loadDebuggerTab,
  timeline: loadTimelineTab,
};

/** Catches a failed chunk load so the dock keeps working; Retry re-requests the chunk. */
class PanelLoadBoundary extends Component<{ label: string; onRetry: () => void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className={styles.panelStatus} role="status">
        <p>Couldn't load the {this.props.label} tab. Check your connection and try again.</p>
        <button
          type="button"
          className={styles.retry}
          onClick={() => {
            this.setState({ failed: false });
            this.props.onRetry();
          }}
        >
          <RotateCw size={16} aria-hidden="true" />
          Retry
        </button>
      </div>
    );
  }
}

/** Renders a lazily loaded panel; React.lazy caches a rejection, so Retry builds a fresh lazy component. */
function LazyPanel({ id, label, Panel }: { id: BottomDockTab; label: string; Panel: ComponentType }) {
  const [Current, setCurrent] = useState<ComponentType>(() => Panel);
  const retry = () => {
    const load = LAZY_LOADERS[id];
    if (load !== undefined) setCurrent(() => lazy(load));
  };
  return (
    <PanelLoadBoundary label={label} onRetry={retry}>
      <Suspense
        fallback={
          <ProgressStatus state={`Loading ${label}…`} />
        }
      >
        <Current />
      </Suspense>
    </PanelLoadBoundary>
  );
}

/** One tab per file under `tabs/`. Feature tasks replace their tab's placeholder file. */
export const DOCK_TABS: ReadonlyArray<{ id: BottomDockTab; label: string; Panel: ComponentType }> = [
  { id: "console", label: "Console", Panel: ConsoleTab },
  { id: "problems", label: "Problems", Panel: ProblemsTab },
  { id: "statements", label: "Statements", Panel: StatementsTab },
  { id: "debugger", label: "Debugger", Panel: DebuggerTab },
  { id: "timeline", label: "Timeline", Panel: TimelineTab },
];

export { DOCK_BAR_HEIGHT, DOCK_MAX_FRACTION, DOCK_MIN_HEIGHT, clampDockHeight };

export type BadgeSeverity = "error" | "warning" | "info";
export interface DockBadge {
  count: number;
  severity: BadgeSeverity;
}

export interface BottomDockProps {
  /** Per-tab badge overrides, merged over the badges derived from the store (Problems counts, Console errors). Rendered only when count > 0. */
  badges?: Partial<Record<BottomDockTab, DockBadge>>;
  /** Height the dock may use, in px (the app height). Max dock height is 70% of this. */
  availableHeight: number;
  /** Hide the whole dock (mobile keyboard open). It stays mounted so tab state and scroll survive. */
  hidden?: boolean;
}

function badgeText(tab: string, badge: DockBadge): string {
  const noun = badge.severity === "info" ? "message" : badge.severity;
  return `${tab}: ${badge.count} ${noun}${badge.count === 1 ? "" : "s"}`;
}

export function BottomDock({ badges: badgeOverrides, availableHeight, hidden = false }: BottomDockProps) {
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
      className={`${styles.dock} ${hidden ? styles.dockHidden : ""}`}
      aria-label="Bottom dock"
      data-bottom-dock=""
      data-keyboard-hidden={hidden ? "true" : undefined}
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
        <div role="tablist" aria-label="Bottom dock tabs" className={styles.tabs}>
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
          {LAZY_LOADERS[active.id] !== undefined ? (
            <LazyPanel key={active.id} id={active.id} label={active.label} Panel={active.Panel} />
          ) : (
            <active.Panel />
          )}
        </div>
      )}
    </section>
  );
}
