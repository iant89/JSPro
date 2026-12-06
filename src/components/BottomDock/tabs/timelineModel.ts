import type { TimelineFilter, TimelineRange } from "../../../app/slices/timeline";
import type { DiagnosticCategory } from "../../../types/diagnostics";
import type { DiagnosticTimelineEvent, TimelineEventType } from "../../../types/timeline";
import { eventDiagnostic, type EventTarget } from "../../../services/timeline/resolveEventTarget";

/** Rows rendered at once; "Show older" adds another page. Keeps a 2,000-event timeline cheap to render. */
export const PAGE_SIZE = 100;

export const EVENT_TYPES: ReadonlyArray<{ type: TimelineEventType; label: string }> = [
  { type: "created", label: "Created" },
  { type: "changed", label: "Changed" },
  { type: "resolved", label: "Resolved" },
  { type: "reintroduced", label: "Reintroduced" },
  { type: "severity-changed", label: "Severity changed" },
  { type: "location-changed", label: "Location changed" },
  { type: "analysis-completed", label: "Analysis completed" },
];

export const EVENT_LABEL: Record<TimelineEventType, string> = Object.fromEntries(
  EVENT_TYPES.map((e) => [e.type, e.label]),
) as Record<TimelineEventType, string>;

export const RANGES: ReadonlyArray<{ range: TimelineRange; label: string; ms: number | null }> = [
  { range: "all", label: "All time", ms: null },
  { range: "5m", label: "Last 5 minutes", ms: 5 * 60_000 },
  { range: "1h", label: "Last hour", ms: 60 * 60_000 },
  { range: "24h", label: "Last 24 hours", ms: 24 * 60 * 60_000 },
];

export const SEVERITY_OPTIONS: ReadonlyArray<{ category: DiagnosticCategory; label: string }> = [
  { category: "error", label: "Errors" },
  { category: "warning", label: "Warnings" },
  { category: "information", label: "Info" },
];

/** Severity the event is about; `analysis-completed` has none. */
export function eventSeverity(event: DiagnosticTimelineEvent): DiagnosticCategory | null {
  return eventDiagnostic(event)?.category ?? null;
}

/** Applies the filter and returns the matching events newest first. */
export function filterEvents(
  events: readonly DiagnosticTimelineEvent[],
  filter: TimelineFilter,
  now: number,
): DiagnosticTimelineEvent[] {
  const span = RANGES.find((r) => r.range === filter.range)?.ms ?? null;
  const since = span === null ? -Infinity : now - span;
  const out = events.filter(
    (e) =>
      (filter.eventType === null || e.eventType === filter.eventType) &&
      (filter.fileId === null || e.fileId === filter.fileId) &&
      (filter.severity === null || eventSeverity(e) === filter.severity) &&
      e.timestamp >= since,
  );
  // Stored oldest first. Timestamps within one analysis are strictly increasing, so a plain reverse keeps order.
  return out.reverse();
}

export function isFiltered(filter: TimelineFilter): boolean {
  return filter.eventType !== null || filter.fileId !== null || filter.severity !== null || filter.range !== "all";
}

/** The note a row shows about where a tap leads, or null when it leads exactly to the recorded place. */
export function targetNote(event: DiagnosticTimelineEvent, target: EventTarget): string | null {
  switch (target.kind) {
    case "exact":
      return null;
    case "shifted":
      return `Location shifted${target.recordedLine !== undefined ? ` (was line ${target.recordedLine})` : ""}: opens where it is now`;
    case "file-deleted":
      return "File deleted";
    case "recorded":
      return event.eventType === "resolved" ? "Resolved: opens the line where it was" : "No longer reported: opens the recorded line";
    case "none":
      return null;
  }
}

export function formatTime(timestamp: number, now: number): string {
  const d = new Date(timestamp);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return new Date(now).toDateString() === d.toDateString() ? time : `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${time}`;
}
