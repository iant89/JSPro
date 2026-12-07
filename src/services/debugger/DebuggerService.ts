import { debuggerActions, type AppStore } from "../../app/appStore";
import type { TraceCaptureNotes, TraceEndReason, TraceFrame } from "../../types/debugger";
import type { RuntimeError } from "../../types/execution";
import type { FileId, RunId } from "../../types/ids";

/** What ExecutionService tells the debugger while a trace run is in progress. */
export interface TraceSink {
  begin(runId: RunId, stepLimit: number): void;
  /** Frames arrive in batches, in order. Locations still carry `fileId: null`. */
  append(frames: TraceFrame[]): void;
  /** The trace is over. `frames` already received are kept, so a Stop still yields a partial trace. */
  finish(info: { endReason: TraceEndReason; error?: RuntimeError; capture?: TraceCaptureNotes }): void;
}

export interface DebuggerServiceOptions {
  store: AppStore;
  /** Maps a virtual path ("src/utils.ts") to the current project's file id, or null when there is none. */
  resolveFileId: (path: string) => FileId | null;
}

/**
 * Collects a trace while it records and stores the finished ExecutionTrace in the debugger slice
 * (P5-02). Frames stay here (not in the store) until the trace ends, so the UI never renders a half-built trace.
 * Navigation over the trace belongs to TracePlayer (P5-04).
 */
export class DebuggerService implements TraceSink {
  private frames: TraceFrame[] = [];
  private runId: RunId | null = null;
  private stepLimit = 0;
  private readonly fileIds = new Map<string, FileId | null>();

  constructor(private readonly options: DebuggerServiceOptions) {}

  begin(runId: RunId, stepLimit: number): void {
    this.frames = [];
    this.runId = runId;
    this.stepLimit = stepLimit;
    this.fileIds.clear();
    debuggerActions.setTrace(this.options.store, null);
    debuggerActions.setRecording(this.options.store, true, stepLimit);
  }

  append(frames: TraceFrame[]): void {
    if (this.runId === null) return;
    for (const frame of frames) {
      this.resolve(frame.location);
      this.resolve(frame.endLocation);
      for (const s of frame.callStack) this.resolve(s.location);
      this.frames.push(frame);
    }
    debuggerActions.setRecordedSteps(this.options.store, this.frames.length);
  }

  finish(info: { endReason: TraceEndReason; error?: RuntimeError; capture?: TraceCaptureNotes }): void {
    if (this.runId === null) return;
    const trace = {
      runId: this.runId,
      frames: this.frames,
      endReason: info.endReason,
      stepLimit: this.stepLimit,
      ...(info.error ? { error: info.error } : {}),
      ...(info.capture ? { capture: info.capture } : {}),
    };
    this.runId = null;
    this.frames = [];
    debuggerActions.setTrace(this.options.store, trace);
    debuggerActions.setRecording(this.options.store, false);
  }

  private resolve(location: TraceFrame["location"]): void {
    if (location.fileId !== null) return;
    let id = this.fileIds.get(location.path);
    if (id === undefined) {
      id = this.options.resolveFileId(location.path);
      this.fileIds.set(location.path, id);
    }
    location.fileId = id;
  }
}
