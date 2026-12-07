import { Circle, CircleAlert, FilterX, Info, Trash2, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { timelineActions } from "../../../app/appStore";
import type { TimelineRange } from "../../../app/slices/timeline";
import { useAppServices } from "../../../app/StoreContext";
import { useStoreSelector } from "../../../hooks/useStoreSelector";
import { eventDiagnostic, resolveEventTarget } from "../../../services/timeline/resolveEventTarget";
import type { DiagnosticCategory } from "../../../types/diagnostics";
import type { FileId } from "../../../types/ids";
import type { TimelineEventType } from "../../../types/timeline";
import styles from "../BottomDock.module.css";
import {
  EVENT_LABEL,
  EVENT_TYPES,
  filterEvents,
  formatTime,
  isFiltered,
  PAGE_SIZE,
  RANGES,
  SEVERITY_OPTIONS,
  targetNote,
} from "./timelineModel";

const ICONS = { error: CircleAlert, warning: TriangleAlert, information: Info } as const;
const ICON_CLASS = { error: "iconError", warning: "iconWarning", information: "iconInfo" } as const;

/**
 * Diagnostic history of the active project, newest first, with filters. Tapping an event opens its source
 * when that is still meaningful; the row says when the location shifted, the problem is gone or the file was deleted.
 */
export function TimelineTab() {
  const { store, commands, workspace } = useAppServices();
  const { events, filter, loading, error, truncated } = useStoreSelector((s) => s.timeline);
  const liveItems = useStoreSelector((s) => s.diagnostics.items);
  const recording = useStoreSelector((s) => s.settings.timelineAutoRecord);
  const [pages, setPages] = useState(1);
  // The reference time for "Last hour" etc. moves when the events or the filter change, which is when it matters.
  const now = useMemo(() => Date.now(), [events, filter]);
  const matching = useMemo(() => filterEvents(events, filter, now), [events, filter, now]);
  const shown = matching.slice(0, pages * PAGE_SIZE);

  // Files named in the history (a deleted file stays selectable so its events can still be isolated).
  const files = useMemo(() => {
    const ids = new Map<FileId, string>();
    for (const e of events) {
      if (!ids.has(e.fileId)) ids.set(e.fileId, workspace.files.pathOf(e.fileId) ?? "(deleted file)");
    }
    return [...ids].sort((a, b) => a[1].localeCompare(b[1]));
  }, [events, workspace, loading]);

  const setFilter = (patch: Parameters<typeof timelineActions.setFilter>[1]) => {
    setPages(1);
    timelineActions.setFilter(store, patch);
  };

  let empty: string | null = null;
  if (matching.length === 0) {
    if (loading) empty = "Loading the timeline…";
    else if (events.length > 0) empty = "No events match the filters.";
    else empty = recording ? "No events yet. Changes to the project's problems are recorded here after each analysis." : "No events yet. Recording is off.";
  }

  return (
    <div className={styles.problems}>
      <div className={styles.timelineBar}>
        <span className={styles.recording} role="status" data-recording={recording ? "on" : "off"}>
          <Circle size={12} aria-hidden="true" className={recording ? styles.recDotOn : styles.recDotOff} fill="currentColor" />
          {recording ? "Recording on" : "Recording off"}
        </span>
        <button
          type="button"
          className={`${styles.filter} ${styles.iconOnly}`}
          aria-label="Clear timeline"
          title="Clear timeline"
          disabled={!commands.isEnabled("timeline.clear")}
          onClick={() => void commands.execute("timeline.clear")}
        >
          <Trash2 size={18} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.timelineFilters} role="group" aria-label="Filter the timeline">
        <label className={styles.selectLabel}>
          Event
          <select
            className={styles.select}
            value={filter.eventType ?? ""}
            onChange={(e) => setFilter({ eventType: e.target.value === "" ? null : (e.target.value as TimelineEventType) })}
          >
            <option value="">All events</option>
            {EVENT_TYPES.map(({ type, label }) => (
              <option key={type} value={type}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.selectLabel}>
          Severity
          <select
            className={styles.select}
            value={filter.severity ?? ""}
            onChange={(e) => setFilter({ severity: e.target.value === "" ? null : (e.target.value as DiagnosticCategory) })}
          >
            <option value="">All severities</option>
            {SEVERITY_OPTIONS.map(({ category, label }) => (
              <option key={category} value={category}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.selectLabel}>
          File
          <select
            className={styles.select}
            value={filter.fileId ?? ""}
            onChange={(e) => setFilter({ fileId: e.target.value === "" ? null : (e.target.value as FileId) })}
          >
            <option value="">All files</option>
            {files.map(([id, path]) => (
              <option key={id} value={id}>
                {path}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.selectLabel}>
          Time
          <select
            className={styles.select}
            value={filter.range}
            onChange={(e) => setFilter({ range: e.target.value as TimelineRange })}
          >
            {RANGES.map(({ range, label }) => (
              <option key={range} value={range}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {isFiltered(filter) && (
          <button
            type="button"
            className={styles.filter}
            onClick={() => {
              setPages(1);
              timelineActions.resetFilter(store);
            }}
          >
            <FilterX size={16} aria-hidden="true" />
            Reset filters
          </button>
        )}
      </div>
      {error !== null && (
        <p className={styles.status} role="alert">
          {error}
        </p>
      )}
      {truncated && (
        <p className={styles.status}>Only the most recent events are kept. The oldest events were dropped.</p>
      )}
      {empty !== null && <p className={styles.empty}>{empty}</p>}
      {matching.length > 0 && (
        <p className={styles.status} role="status">
          {matching.length} {matching.length === 1 ? "event" : "events"}
          {isFiltered(filter) ? ` of ${events.length}` : ""}, newest first
        </p>
      )}
      <ul className={styles.problemList} aria-label="Timeline events">
        {shown.map((e) => {
          const d = eventDiagnostic(e);
          const Icon = d === undefined ? Info : ICONS[d.category];
          const target = resolveEventTarget(e, liveItems, (id) => workspace.files.pathOf(id) !== undefined);
          const note = targetNote(e, target);
          const path = target.kind === "file-deleted" ? "(deleted file)" : (workspace.files.pathOf(d?.fileId ?? e.fileId) ?? "");
          const line = d?.startLine;
          const where = e.eventType === "analysis-completed" ? "" : `${path}${line !== undefined ? `:${line}` : ""}`;
          const body = (
            <>
              <Icon size={18} aria-hidden="true" className={d === undefined ? undefined : styles[ICON_CLASS[d.category]]} />
              <span className={styles.timelineText}>
                <span className={styles.timelineHead}>
                  <span className={styles.timelineType}>{EVENT_LABEL[e.eventType]}</span>
                  <span className={styles.problemMeta}>{formatTime(e.timestamp, now)}</span>
                </span>
                <span className={styles.problemMessage}>{e.message}</span>
                {where !== "" && <span className={styles.problemMeta}>{where}</span>}
                {note !== null && <span className={styles.timelineNote}>{note}</span>}
              </span>
            </>
          );
          const label = `${EVENT_LABEL[e.eventType]}: ${e.message}${where !== "" ? `, ${where}` : ""}${note !== null ? `. ${note}` : ""}`;
          return (
            <li key={e.id}>
              {target.kind === "none" || target.kind === "file-deleted" ? (
                <div className={`${styles.problem} ${styles.timelineStatic}`} role="group" aria-label={label}>
                  {body}
                </div>
              ) : (
                <button
                  type="button"
                  className={styles.problem}
                  aria-label={label}
                  onClick={() => void commands.execute("timeline.goTo", { eventId: e.id })}
                >
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {matching.length > shown.length && (
        <button type="button" className={styles.filter} onClick={() => setPages((p) => p + 1)}>
          Show older ({matching.length - shown.length} more)
        </button>
      )}
    </div>
  );
}
