import type { AppStore } from "../../app/appStore";
import { timelineActions } from "../../app/slices/timeline";
import type { Diagnostic } from "../../types/diagnostics";
import type { ProjectId } from "../../types/ids";
import type { DiagnosticTimelineEvent } from "../../types/timeline";
import type { PersistenceStore } from "../files/PersistenceStore";
import { newId } from "../files/ids";
import { diffDiagnostics, type DiagnosticChange } from "./diffDiagnostics";

/** Most events kept per project; the oldest are pruned beyond it. */
export const MAX_TIMELINE_EVENTS = 2000;

export interface TimelineServiceOptions {
  store: AppStore;
  db: Pick<PersistenceStore, "addTimelineEvents" | "listTimeline" | "deleteTimelineEvents" | "clearTimeline">;
  now?: () => number;
  newId?: () => string;
  maxEvents?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

interface ProjectState {
  /** Diagnostics at the last recorded (or silently adopted) analysis. */
  baseline: Diagnostic[];
  everResolved: Set<string>;
  events: DiagnosticTimelineEvent[];
  /** False until the first analysis of this session has been seen. */
  baselined: boolean;
}

function describe(c: DiagnosticChange): string {
  const d = c.current ?? c.previous!;
  const where = d.startLine !== undefined ? ` (line ${d.startLine})` : "";
  switch (c.eventType) {
    case "created":
      return `New ${d.category}: ${d.message}${where}`;
    case "reintroduced":
      return `Reintroduced ${d.category}: ${d.message}${where}`;
    case "resolved":
      return `Resolved ${d.category}: ${d.message}${where}`;
    case "changed":
      return `Changed: "${c.previous!.message}" is now "${c.current!.message}"${where}`;
    case "severity-changed":
      return `${d.message}: ${c.previous!.category} is now ${c.current!.category}${where}`;
    case "location-changed":
      return `Moved from line ${c.previous!.startLine ?? "?"} to line ${c.current!.startLine ?? "?"}: ${d.message}`;
  }
}

/**
 * Records how diagnostics evolve (ARCHITECTURE section 7): after each analysis settles, diffs the
 * result against the last recorded one and stores the transitions per project.
 *
 * - Settling: results arrive through the `diagnostics` slice; recording happens once no new
 *   result has arrived for one `diagnosticsDebounceMs` window, so typing does not flood it.
 * - The first analysis of a project in a session is adopted silently when events were already
 *   saved (files only change inside the app); with no saved events it records the initial
 *   problems as `created`.
 * - `analysis-completed` is added once per recorded analysis that produced other events.
 * - `timelineAutoRecord` off: the baseline still advances, nothing is written.
 */
export class DiagnosticTimelineService {
  private readonly now: () => number;
  private readonly makeId: () => string;
  private readonly max: number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (h: unknown) => void;
  private readonly projects = new Map<ProjectId, ProjectState>();
  private unsubscribe: (() => void) | null = null;
  private timer: unknown = null;
  private lastVersion: number;
  private shownProject: ProjectId | null = null;
  private chain: Promise<void> = Promise.resolve();
  private disposed = false;
  private pending: { projectId: ProjectId } | null = null;

  constructor(private readonly o: TimelineServiceOptions) {
    this.now = o.now ?? Date.now;
    this.makeId = o.newId ?? newId;
    this.max = o.maxEvents ?? MAX_TIMELINE_EVENTS;
    this.setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = o.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    this.lastVersion = o.store.getState().diagnostics.version;
  }

  start(): () => void {
    if (this.unsubscribe) return this.unsubscribe;
    this.unsubscribe = this.o.store.subscribe(() => this.onState());
    this.onState();
    return () => this.dispose();
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
  }

  /** Resolves when queued work has finished (tests). */
  idle(): Promise<void> {
    return this.chain;
  }

  /** Forgets in-memory state for a project after its timeline was cleared elsewhere. */
  reset(projectId: ProjectId): void {
    this.projects.delete(projectId);
  }

  /**
   * Deletes the stored timeline of a project and empties what the tab shows. Does not ask: the
   * `timeline.clear` command asks first. Resolves false (and sets the timeline error) if storage fails.
   */
  async clear(projectId: ProjectId): Promise<boolean> {
    let ok = false;
    this.enqueue(async () => {
      try {
        await this.o.db.clearTimeline(projectId);
      } catch (err) {
        timelineActions.setError(this.o.store, `Could not clear the timeline: ${err instanceof Error ? err.message : String(err)}`);
        return;
      }
      this.reset(projectId);
      if (this.pending?.projectId === projectId) this.pending = null;
      if (this.o.store.getState().workspace.activeProjectId === projectId) {
        timelineActions.clear(this.o.store);
        timelineActions.setError(this.o.store, null);
      }
      ok = true;
    });
    await this.chain;
    return ok;
  }

  private onState(): void {
    if (this.disposed) return;
    const s = this.o.store.getState();
    const projectId = s.workspace.activeProjectId;
    if (projectId !== this.shownProject) {
      this.shownProject = projectId;
      if (projectId !== null) this.enqueue(() => this.show(projectId));
      else timelineActions.setEvents(this.o.store, []);
    }
    if (s.diagnostics.version !== this.lastVersion) {
      this.lastVersion = s.diagnostics.version;
      if (s.diagnostics.status === "ready" && projectId !== null) {
        this.pending = { projectId };
        if (this.timer !== null) this.clearTimer(this.timer);
        this.timer = this.setTimer(() => {
          this.timer = null;
          this.settle();
        }, Math.max(0, s.settings.diagnosticsDebounceMs));
      }
    }
  }

  private enqueue(work: () => Promise<void>): void {
    this.chain = this.chain.then(work).catch((err) => {
      timelineActions.setError(this.o.store, `Timeline: ${err instanceof Error ? err.message : String(err)}`);
    });
  }

  private async load(projectId: ProjectId): Promise<ProjectState> {
    const known = this.projects.get(projectId);
    if (known) return known;
    const events = await this.o.db.listTimeline(projectId, { limit: this.max });
    const last = new Map<string, DiagnosticTimelineEvent["eventType"]>();
    for (const e of events) if (e.eventType !== "analysis-completed") last.set(e.diagnosticFingerprint, e.eventType);
    const everResolved = new Set<string>();
    for (const [fp, type] of last) if (type === "resolved") everResolved.add(fp);
    const state: ProjectState = { baseline: [], everResolved, events, baselined: false };
    this.projects.set(projectId, state);
    return state;
  }

  private async show(projectId: ProjectId): Promise<void> {
    timelineActions.setLoading(this.o.store, true);
    const state = await this.load(projectId);
    if (this.o.store.getState().workspace.activeProjectId === projectId) this.publish(state);
  }

  private publish(state: ProjectState, truncated = state.events.length >= this.max): void {
    timelineActions.setEvents(this.o.store, state.events);
    timelineActions.setTruncated(this.o.store, truncated);
  }

  private settle(): void {
    const pending = this.pending;
    this.pending = null;
    if (!pending || this.disposed) return;
    const { diagnostics, workspace, settings } = this.o.store.getState();
    if (workspace.activeProjectId !== pending.projectId) return; // switched away: the new project's analysis will follow
    const items = diagnostics.items.slice();
    const record = settings.timelineAutoRecord;
    this.enqueue(() => this.record(pending.projectId, items, record));
  }

  private async record(projectId: ProjectId, items: Diagnostic[], record: boolean): Promise<void> {
    const state = await this.load(projectId);
    const first = !state.baselined;
    state.baselined = true;
    const adoptSilently = !record || (first && state.events.length > 0);
    const prev = state.baseline;
    state.baseline = items;
    if (adoptSilently) return;

    const changes = diffDiagnostics(prev, items, state.everResolved);
    if (changes.length === 0) return;
    const at = this.now();
    let seq = 0;
    const mk = (c: DiagnosticChange): DiagnosticTimelineEvent => {
      const d = c.current ?? c.previous!;
      return {
        id: this.makeId(),
        projectId,
        fileId: d.fileId,
        diagnosticFingerprint: d.fingerprint,
        eventType: c.eventType,
        // Strictly increasing within a batch so the (project, time) index keeps their order.
        timestamp: at + seq++,
        ...(c.previous ? { previousDiagnostic: c.previous } : {}),
        ...(c.current ? { currentDiagnostic: c.current } : {}),
        message: describe(c),
      };
    };
    const events = changes.map(mk);
    const counts = new Map<string, number>();
    for (const c of changes) counts.set(c.eventType, (counts.get(c.eventType) ?? 0) + 1);
    const summary = [...counts].map(([type, n]) => `${n} ${type}`).join(", ");
    events.push({
      id: this.makeId(),
      projectId,
      // One event per analysis, so it carries the first affected file; its fingerprint is empty.
      fileId: events[0]!.fileId,
      diagnosticFingerprint: "",
      eventType: "analysis-completed",
      timestamp: at + seq,
      message: `Analysis completed: ${summary}`,
    });

    try {
      await this.o.db.addTimelineEvents(events);
    } catch (err) {
      timelineActions.setError(this.o.store, `Could not save timeline events: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    let all = [...state.events, ...events];
    let pruned = false;
    if (all.length > this.max) {
      const drop = all.slice(0, all.length - this.max);
      all = all.slice(drop.length);
      pruned = true;
      try {
        await this.o.db.deleteTimelineEvents(drop.map((e) => e.id));
      } catch (err) {
        timelineActions.setError(this.o.store, `Could not prune timeline: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    state.events = all;
    if (this.o.store.getState().workspace.activeProjectId === projectId) this.publish(state, pruned || undefined);
  }
}
