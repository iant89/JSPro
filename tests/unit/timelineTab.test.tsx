import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppStore, diagnosticsActions, settingsActions, timelineActions, workspaceActions } from "../../src/app/appStore";
import { CommandRegistry, registerCoreCommands } from "../../src/app/commands";
import { AppServicesProvider } from "../../src/app/StoreContext";
import { TimelineTab } from "../../src/components/BottomDock/tabs/TimelineTab";
import { filterEvents, PAGE_SIZE } from "../../src/components/BottomDock/tabs/timelineModel";
import { MemoryStore } from "../../src/services/files/MemoryStore";
import { createWorkspaceServices } from "../../src/services/files/workspaceServices";
import { resolveEventTarget } from "../../src/services/timeline/resolveEventTarget";
import { DiagnosticTimelineService } from "../../src/services/timeline/DiagnosticTimelineService";
import type { Diagnostic } from "../../src/types/diagnostics";
import { asFileId, asProjectId } from "../../src/types/ids";
import type { DiagnosticTimelineEvent, TimelineEventType } from "../../src/types/timeline";
import { EMPTY_TIMELINE_FILTER } from "../../src/app/slices/timeline";

const A = asFileId("a");
const B = asFileId("b");
const P = asProjectId("p");
const PATHS: Record<string, string> = { a: "src/a.ts", b: "b.ts" };

function diag(over: Partial<Diagnostic> & { fingerprint: string }): Diagnostic {
  return { id: `${over.fingerprint}:1`, fileId: A, category: "error", message: "Cannot find name 'y'.", source: "semantic", startLine: 3, startColumn: 5, looseFingerprint: `loose-${over.fingerprint}`, ...over };
}

let n = 0;
function ev(type: TimelineEventType, d: Diagnostic | undefined, timestamp: number, over: Partial<DiagnosticTimelineEvent> = {}): DiagnosticTimelineEvent {
  return {
    id: `e${++n}`,
    projectId: P,
    fileId: d?.fileId ?? A,
    diagnosticFingerprint: d?.fingerprint ?? "",
    eventType: type,
    timestamp,
    ...(type === "resolved" ? (d ? { previousDiagnostic: d } : {}) : d ? { currentDiagnostic: d } : {}),
    message: `${type} ${d?.message ?? ""}`.trim(),
    ...over,
  };
}

const exists = (id: string) => PATHS[id] !== undefined;

afterEach(() => vi.restoreAllMocks());

describe("resolveEventTarget", () => {
  const d = diag({ fingerprint: "f1" });
  it("is exact when the live diagnostic is on the recorded line", () => {
    expect(resolveEventTarget(ev("created", d, 1), [d], exists)).toEqual({ kind: "exact", live: d });
  });
  it("says shifted when the same problem is on another line (also via the loose fingerprint)", () => {
    const moved = diag({ fingerprint: "f1", startLine: 9 });
    expect(resolveEventTarget(ev("created", d, 1), [moved], exists)).toMatchObject({ kind: "shifted", recordedLine: 3 });
    const bucketMoved = diag({ fingerprint: "other", looseFingerprint: "loose-f1", startLine: 60 });
    expect(resolveEventTarget(ev("created", d, 1), [bucketMoved], exists)).toMatchObject({ kind: "shifted", live: bucketMoved });
  });
  it("picks the nearest of several matches", () => {
    const far = diag({ fingerprint: "f1", id: "far", startLine: 40 });
    const near = diag({ fingerprint: "f1", id: "near", startLine: 5 });
    expect(resolveEventTarget(ev("created", d, 1), [far, near], exists)).toMatchObject({ live: near });
  });
  it("opens the recorded line when nothing live matches, and reports a deleted file", () => {
    expect(resolveEventTarget(ev("resolved", d, 1), [], exists)).toEqual({ kind: "recorded", fileId: A, line: 3, column: 5 });
    const gone = diag({ fingerprint: "g", fileId: asFileId("zzz") });
    expect(resolveEventTarget(ev("created", gone, 1), [gone], exists)).toEqual({ kind: "file-deleted" });
  });
  it("offers no go-to for analysis-completed", () => {
    expect(resolveEventTarget(ev("analysis-completed", undefined, 1), [d], exists)).toEqual({ kind: "none" });
  });
  it("ignores a live diagnostic of another file", () => {
    const other = diag({ fingerprint: "f1", fileId: B });
    expect(resolveEventTarget(ev("created", d, 1), [other], exists).kind).toBe("recorded");
  });
});

describe("filterEvents", () => {
  const warn = diag({ fingerprint: "w", category: "warning", fileId: B });
  const d = diag({ fingerprint: "e" });
  const events = [ev("created", d, 1000), ev("created", warn, 2000), ev("resolved", d, 3000), ev("analysis-completed", undefined, 3001)];
  it("returns newest first and combines filters", () => {
    expect(filterEvents(events, EMPTY_TIMELINE_FILTER, 4000).map((e) => e.timestamp)).toEqual([3001, 3000, 2000, 1000]);
    expect(filterEvents(events, { ...EMPTY_TIMELINE_FILTER, eventType: "created", severity: "warning" }, 4000)).toHaveLength(1);
    expect(filterEvents(events, { ...EMPTY_TIMELINE_FILTER, fileId: B }, 4000)).toHaveLength(1);
    // analysis-completed has no severity, so any severity filter hides it
    expect(filterEvents(events, { ...EMPTY_TIMELINE_FILTER, severity: "error" }, 4000).map((e) => e.eventType)).toEqual(["resolved", "created"]);
  });
  it("applies the time range", () => {
    const old = [ev("created", d, 1000), ev("created", d, 10 * 60_000)];
    expect(filterEvents(old, { ...EMPTY_TIMELINE_FILTER, range: "5m" }, 11 * 60_000).map((e) => e.timestamp)).toEqual([10 * 60_000]);
  });
});

function setup(events: DiagnosticTimelineEvent[] = [], live: Diagnostic[] = []) {
  const store = createAppStore();
  const db = new MemoryStore();
  const workspace = createWorkspaceServices(store, { db });
  vi.spyOn(workspace.files, "pathOf").mockImplementation((id) => PATHS[id]);
  const timeline = new DiagnosticTimelineService({ store, db });
  const commands = new CommandRegistry({ store, workspace, timeline });
  registerCoreCommands(commands);
  workspaceActions.setActiveProject(store, P);
  act(() => {
    diagnosticsActions.setResult(store, { version: 1, diagnostics: live, durationMs: 1 });
    timelineActions.setEvents(store, events);
  });
  const utils = render(
    <AppServicesProvider value={{ store, commands, workspace }}>
      <TimelineTab />
    </AppServicesProvider>,
  );
  return { store, db, workspace, commands, timeline, ...utils };
}

describe("TimelineTab", () => {
  it("lists events newest first with the recording indicator mirroring the setting", () => {
    const d = diag({ fingerprint: "f" });
    const { store } = setup([ev("created", d, 1000), ev("resolved", d, 2000)], [d]);
    const rows = within(screen.getByRole("list", { name: "Timeline events" })).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Resolved");
    expect(rows[1]).toHaveTextContent("Created");
    expect(screen.getByText("Recording on")).toBeInTheDocument();
    act(() => settingsActions.patch(store, { timelineAutoRecord: false }));
    expect(screen.getByText("Recording off")).toBeInTheDocument();
  });

  it("filters by event type and shows an empty-filter message", async () => {
    const user = userEvent.setup();
    const d = diag({ fingerprint: "f" });
    setup([ev("created", d, 1000), ev("resolved", d, 2000)], [d]);
    await user.selectOptions(screen.getByLabelText("Event"), "resolved");
    expect(within(screen.getByRole("list", { name: "Timeline events" })).getAllByRole("listitem")).toHaveLength(1);
    await user.selectOptions(screen.getByLabelText("Severity"), "warning");
    expect(screen.getByText("No events match the filters.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(within(screen.getByRole("list", { name: "Timeline events" })).getAllByRole("listitem")).toHaveLength(2);
  });

  it("pages long histories", async () => {
    const user = userEvent.setup();
    const d = diag({ fingerprint: "f" });
    const many = Array.from({ length: PAGE_SIZE + 5 }, (_, i) => ev("changed", d, 1000 + i));
    setup(many, [d]);
    expect(screen.getAllByRole("listitem")).toHaveLength(PAGE_SIZE);
    await user.click(screen.getByRole("button", { name: /Show older \(5 more\)/ }));
    expect(screen.getAllByRole("listitem")).toHaveLength(PAGE_SIZE + 5);
  });

  it("notes shifted locations, deleted files, and offers no go-to for analysis-completed", () => {
    const moved = diag({ fingerprint: "m", startLine: 20 });
    const was = diag({ fingerprint: "m", startLine: 3 });
    const gone = diag({ fingerprint: "g", fileId: asFileId("zzz") });
    setup([ev("created", was, 1), ev("created", gone, 2), ev("analysis-completed", undefined, 3)], [moved]);
    expect(screen.getByRole("button", { name: /Location shifted \(was line 3\)/ })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /File deleted/ })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /Analysis completed/ })).toBeInTheDocument();
    expect(screen.getAllByRole("button").filter((b) => /Analysis completed/.test(b.getAttribute("aria-label") ?? ""))).toHaveLength(0);
  });

  it("shows the dropped-events note when truncated", () => {
    const { store } = setup([], []);
    act(() => timelineActions.setTruncated(store, true));
    expect(screen.getByText(/oldest events were dropped/)).toBeInTheDocument();
  });

  it("tapping an event opens its file and asks the editor to reveal the live problem", async () => {
    const user = userEvent.setup();
    const d = diag({ fingerprint: "f" });
    const { workspace, store } = setup([ev("created", d, 1)], [d]);
    const open = vi.spyOn(workspace.tabs, "open").mockReturnValue(true);
    await user.click(screen.getByRole("button", { name: /Created/ }));
    expect(open).toHaveBeenCalledWith(A);
    expect(store.getState().diagnostics.focus).toMatchObject({ diagnosticId: d.id, fileId: A });
  });

  it("a resolved event reveals the recorded line", async () => {
    const user = userEvent.setup();
    const d = diag({ fingerprint: "f", startLine: 7, startColumn: 2 });
    const { workspace, store } = setup([ev("resolved", d, 1)], []);
    vi.spyOn(workspace.tabs, "open").mockReturnValue(true);
    await user.click(screen.getByRole("button", { name: /Resolved/ }));
    expect(store.getState().diagnostics.focus).toMatchObject({ diagnosticId: "", fileId: A, startLine: 7, startColumn: 2 });
  });

  it("Clear timeline asks first; declining keeps events, confirming clears storage and state", async () => {
    const user = userEvent.setup();
    const d = diag({ fingerprint: "f" });
    const { store, workspace, db } = setup([ev("created", d, 1)], [d]);
    await db.addTimelineEvents([ev("created", d, 1)]);
    const asked: unknown[] = [];
    let answer = false;
    workspace.confirmations.setHandler(async (r) => (asked.push(r), answer));
    await user.click(screen.getByRole("button", { name: "Clear timeline" }));
    expect(asked).toEqual([{ kind: "clear-timeline", eventCount: 1 }]);
    expect(store.getState().timeline.events).toHaveLength(1);
    answer = true;
    await user.click(screen.getByRole("button", { name: "Clear timeline" }));
    await vi.waitFor(() => expect(store.getState().timeline.events).toHaveLength(0));
    expect(await db.listTimeline(P)).toEqual([]);
    expect(screen.getByRole("button", { name: "Clear timeline" })).toBeDisabled();
  });
});
