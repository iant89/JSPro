import type { DiagnosticTimelineEvent, TimelineEventType } from "../../types/timeline";
import type { FileId } from "../../types/ids";
import type { Store } from "../createStore";

/** Filters for the Timeline tab. `null` means "no filter" for that field. */
export interface TimelineFilter {
  eventType: TimelineEventType | null;
  fileId: FileId | null;
}

/**
 * Diagnostic timeline state for the Timeline tab.
 * Filled by DiagnosticTimelineService (P5-05). Scaffold only (P5-07): no behavior yet.
 */
export interface TimelineSlice {
  /** Events of the active project, oldest first. */
  events: readonly DiagnosticTimelineEvent[];
  loading: boolean;
  /** Last load or write failure, shown to the user. Null when none. */
  error: string | null;
  filter: TimelineFilter;
  /** True when the oldest events were dropped to stay within the per-project cap (2,000). */
  truncated: boolean;
}

export function createTimelineSlice(): TimelineSlice {
  return { events: [], loading: false, error: null, filter: { eventType: null, fileId: null }, truncated: false };
}

type HasTimeline = { timeline: TimelineSlice };

export const timelineActions = {
  /** Replaces the events of the active project. */
  setEvents: <S extends HasTimeline>(store: Store<S>, events: readonly DiagnosticTimelineEvent[]) =>
    store.setState((s) => ({ ...s, timeline: { ...s.timeline, events: [...events], loading: false, error: null } })),
  setLoading: <S extends HasTimeline>(store: Store<S>, loading: boolean) =>
    store.setState((s) => (s.timeline.loading === loading ? s : { ...s, timeline: { ...s.timeline, loading } })),
  setError: <S extends HasTimeline>(store: Store<S>, error: string | null) =>
    store.setState((s) => (s.timeline.error === error ? s : { ...s, timeline: { ...s.timeline, error, loading: false } })),
  setFilter: <S extends HasTimeline>(store: Store<S>, patch: Partial<TimelineFilter>) =>
    store.setState((s) => ({ ...s, timeline: { ...s.timeline, filter: { ...s.timeline.filter, ...patch } } })),
  setTruncated: <S extends HasTimeline>(store: Store<S>, truncated: boolean) =>
    store.setState((s) => (s.timeline.truncated === truncated ? s : { ...s, timeline: { ...s.timeline, truncated } })),
  /** Empties the list in the store. Persistence is cleared separately, behind the confirmation gate. */
  clear: <S extends HasTimeline>(store: Store<S>) =>
    store.setState((s) => ({ ...s, timeline: { ...s.timeline, events: [], error: null } })),
} as const;
