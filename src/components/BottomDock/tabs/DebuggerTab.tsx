import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  CornerDownRight,
  CornerRightUp,
  SkipBack,
  SkipForward,
  StepForward,
  X,
} from "lucide-react";
import { useEffect, useReducer, type ComponentType } from "react";
import { useAppServices } from "../../../app/StoreContext";
import { useStoreSelector } from "../../../hooks/useStoreSelector";
import type { FileId } from "../../../types/ids";
import styles from "../BottomDock.module.css";
import own from "./DebuggerTab.module.css";
import { ValueNode } from "./ConsoleValue";
import { ProgressStatus } from "./ProgressStatus";
import { endReasonText, isTruncated, kindLabel, locationText, omittedLocalsNote, staleFileIds } from "./debuggerModel";

const STEP_BUTTONS: ReadonlyArray<{ id: string; label: string; Icon: ComponentType<{ size?: number; "aria-hidden"?: boolean }> }> = [
  { id: "debug.first", label: "First Step", Icon: ChevronFirst },
  { id: "debug.back", label: "Step Back", Icon: ChevronLeft },
  { id: "debug.forward", label: "Step Forward", Icon: ChevronRight },
  { id: "debug.into", label: "Step Into", Icon: CornerDownRight },
  { id: "debug.over", label: "Step Over", Icon: StepForward },
  { id: "debug.out", label: "Step Out", Icon: CornerRightUp },
  { id: "debug.last", label: "Last Step", Icon: ChevronLast },
  { id: "debug.previousBreakpoint", label: "Previous Breakpoint Hit", Icon: SkipBack },
  { id: "debug.nextBreakpoint", label: "Next Breakpoint Hit", Icon: SkipForward },
];

/**
 * Record-and-replay debugger: records a run once, then steps through what was recorded. Everything shown is
 * what the recorder captured; names it did not capture are labelled as such, never shown as undefined.
 */
export function DebuggerTab() {
  const { commands, workspace } = useAppServices();
  const { trace, currentStepIndex, recording, recordedSteps, recordingStepLimit, preparing, breakpointsByFile, traceRecordedAt } =
    useStoreSelector((s) => s.debugger);
  useStoreSelector((s) => s.execution.status); // Record & Trace enablement follows the run state
  // Only Record & Trace compiles instrumented code; a plain Run must not show this state here.
  const compiling = preparing && !recording;
  const [, bump] = useReducer((n: number) => n + 1, 0);
  // A file saved after the recording makes the trace stale; the file service reports every edit.
  useEffect(() => workspace.files.subscribe(() => bump()), [workspace]);

  const frame = trace !== null && currentStepIndex !== null ? trace.frames[currentStepIndex] : undefined;
  const stale =
    trace === null
      ? []
      : staleFileIds(trace, traceRecordedAt, (id) => workspace.files.getNode(id)?.updatedAt).map(
          (id) => workspace.files.pathOf(id) ?? "(deleted file)",
        );
  const breakpoints = Object.entries(breakpointsByFile).flatMap(([fileId, list]) =>
    list.map((b) => ({ fileId: fileId as FileId, line: b.line, enabled: b.enabled })),
  );

  return (
    <div className={own.root}>
      <div className={own.bar} role="toolbar" aria-label="Debugger controls">
        <button
          type="button"
          className={`${own.btn} ${own.record}`}
          aria-label="Record & Trace"
          title="Record & Trace"
          disabled={!commands.isEnabled("debug.recordTrace")}
          onClick={() => void commands.execute("debug.recordTrace")}
        >
          <CircleDot size={16} aria-hidden={true} />
        </button>
        {STEP_BUTTONS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={own.btn}
            aria-label={label}
            title={label}
            disabled={!commands.isEnabled(id)}
            onClick={() => void commands.execute(id)}
          >
            <Icon size={16} aria-hidden={true} />
          </button>
        ))}
      </div>

      {compiling && <ProgressStatus state="Compiling instrumented code…" />}
      {recording && (
        <ProgressStatus
          state="Recording trace…"
          detail={
            recordingStepLimit > 0
              ? `${recordedSteps.toLocaleString()} of up to ${recordingStepLimit.toLocaleString()} steps`
              : `${recordedSteps.toLocaleString()} steps`
          }
          {...(recordingStepLimit > 0 ? { fraction: recordedSteps / recordingStepLimit } : {})}
        />
      )}
      {!recording && !compiling && trace === null && (
        <p className={styles.empty}>
          No trace yet. Record &amp; Trace runs the entry file once and records each step, so you can step back and forth through it. Breakpoints
          mark the steps you can jump to.
        </p>
      )}

      {trace !== null && (
        <>
          <p className={isTruncated(trace.endReason) || trace.endReason === "idle" ? own.warn : own.note}>
            {endReasonText(trace)} {trace.frames.length.toLocaleString()} {trace.frames.length === 1 ? "step" : "steps"} recorded.
          </p>
          {trace.capture !== undefined && trace.capture.stepsWithOmittedLocals > 0 && (
            <p className={own.note}>
              Some locals were not captured at {trace.capture.stepsWithOmittedLocals.toLocaleString()}{" "}
              {trace.capture.stepsWithOmittedLocals === 1 ? "step" : "steps"}.
            </p>
          )}
          {stale.length > 0 && (
            <p className={own.warn} role="status">
              Edited since recording: {stale.join(", ")}. Line numbers in this trace may no longer match the code. Record again to refresh it.
            </p>
          )}
          {trace.error !== undefined && (
            <div>
              <h3 className={own.heading}>Exception</h3>
              <p className={own.error}>
                {trace.error.name}: {trace.error.message}
              </p>
              {trace.error.location !== undefined && (
                <p className={own.where}>{locationText(trace.error.location.path, trace.error.location.line, trace.error.location.column)}</p>
              )}
            </div>
          )}

          {frame === undefined ? (
            trace.frames.length > 0 && <p className={own.note}>Use the step buttons to move through the {trace.frames.length.toLocaleString()} recorded steps.</p>
          ) : (
            <>
              <div>
                <h3 className={own.heading}>
                  Step {(currentStepIndex ?? 0) + 1} of {trace.frames.length.toLocaleString()} · {kindLabel(frame.kind)}
                </h3>
                <p className={own.where}>{locationText(frame.location.path, frame.location.line, frame.location.column)}</p>
              </div>

              <div>
                <h3 className={own.heading}>Call stack</h3>
                {frame.callStack.length === 0 ? (
                  <p className={own.note}>Top level (no function call).</p>
                ) : (
                  <ul className={own.list}>
                    {[...frame.callStack].reverse().map((entry, i) => (
                      <li key={i}>
                        <button
                          type="button"
                          className={own.rowButton}
                          disabled={entry.location.fileId === null}
                          onClick={() =>
                            entry.location.fileId !== null &&
                            void commands.execute("debug.goToLocation", {
                              fileId: entry.location.fileId,
                              line: entry.location.line,
                              column: entry.location.column,
                            })
                          }
                        >
                          {entry.functionName === "" ? "(anonymous)" : entry.functionName}
                          <small>{locationText(entry.location.path, entry.location.line, entry.location.column)}</small>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {frame.depth > frame.callStack.length && (
                  <p className={own.note}>Only the innermost {frame.callStack.length} of {frame.depth} calls were recorded.</p>
                )}
              </div>

              <div>
                <h3 className={own.heading}>Variables</h3>
                {Object.keys(frame.locals).length === 0 && frame.unavailableLocals.length === 0 && (
                  <p className={own.note}>No locals were captured at this step.</p>
                )}
                {Object.entries(frame.locals).map(([name, value]) => (
                  <div key={name} className={own.local}>
                    <ValueNode label={name} value={value} />
                  </div>
                ))}
                {frame.unavailableLocals.map((name) => (
                  <div key={name} className={own.local}>
                    {name}: <span className={own.note}>unavailable (not initialized yet)</span>
                  </div>
                ))}
                {frame.returnValue !== undefined && (
                  <div className={own.local}>
                    <ValueNode label="returned" value={frame.returnValue} />
                  </div>
                )}
                {omittedLocalsNote(frame, trace) !== null && <p className={own.note}>{omittedLocalsNote(frame, trace)}</p>}
                <p className={own.note}>Values are summaries: deep objects, long strings and functions are cut short.</p>
              </div>
            </>
          )}
        </>
      )}

      <div>
        <h3 className={own.heading}>Breakpoints</h3>
        {breakpoints.length === 0 ? (
          <p className={own.note}>None. Tap a line number in the editor, or use Toggle Breakpoint in the Run / Debug menu.</p>
        ) : (
          <ul className={own.list}>
            {breakpoints.map((b) => {
              const path = workspace.files.pathOf(b.fileId) ?? "(deleted file)";
              return (
                <li key={`${b.fileId}:${b.line}`} className={own.row}>
                  <button
                    type="button"
                    className={own.rowButton}
                    onClick={() => void commands.execute("debug.goToLocation", { fileId: b.fileId, line: b.line })}
                  >
                    {path}:{b.line}
                  </button>
                  <button
                    type="button"
                    className={own.btn}
                    aria-label={`Remove breakpoint at ${path} line ${b.line}`}
                    onClick={() => void commands.execute("debug.removeBreakpoint", { fileId: b.fileId, line: b.line })}
                  >
                    <X size={16} aria-hidden={true} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
