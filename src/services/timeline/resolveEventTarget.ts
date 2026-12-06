import type { Diagnostic } from "../../types/diagnostics";
import type { FileId } from "../../types/ids";
import type { DiagnosticTimelineEvent } from "../../types/timeline";

/**
 * Where tapping a timeline event leads, decided against the CURRENT analysis (never a silent wrong jump):
 * - `exact`: a live diagnostic with the same fingerprint sits on the recorded line.
 * - `shifted`: the same problem is reported now, on another line. Navigation goes to where it is now.
 * - `recorded`: the problem is not reported now (resolved or fixed since). Navigation opens the file at the
 *   recorded line, and the row says so.
 * - `file-deleted`: the file no longer exists. Not navigable.
 * - `none`: no source to show (`analysis-completed` events carry an empty fingerprint and only the first affected file).
 */
export type EventTarget =
  | { kind: "exact"; live: Diagnostic }
  | { kind: "shifted"; live: Diagnostic; recordedLine: number | undefined }
  | { kind: "recorded"; fileId: FileId; line: number | undefined; column: number | undefined }
  | { kind: "file-deleted" }
  | { kind: "none" };

/** The diagnostic an event is about: its current one, or for `resolved` the one that went away. */
export function eventDiagnostic(event: DiagnosticTimelineEvent): Diagnostic | undefined {
  return event.currentDiagnostic ?? event.previousDiagnostic;
}

export function resolveEventTarget(
  event: DiagnosticTimelineEvent,
  live: readonly Diagnostic[],
  fileExists: (id: FileId) => boolean,
): EventTarget {
  if (event.eventType === "analysis-completed") return { kind: "none" };
  const recorded = eventDiagnostic(event);
  const fileId = recorded?.fileId ?? event.fileId;
  if (!fileExists(fileId)) return { kind: "file-deleted" };
  const line = recorded?.startLine;

  const sameFile = live.filter((d) => d.fileId === fileId);
  const nearest = (candidates: Diagnostic[]): Diagnostic | undefined => {
    if (candidates.length <= 1 || line === undefined) return candidates[0];
    return candidates.reduce((best, d) =>
      Math.abs((d.startLine ?? Infinity) - line) < Math.abs((best.startLine ?? Infinity) - line) ? d : best,
    );
  };
  const strict = event.diagnosticFingerprint === "" ? [] : sameFile.filter((d) => d.fingerprint === event.diagnosticFingerprint);
  const loosePrint = recorded?.looseFingerprint;
  const match = nearest(strict) ?? (loosePrint === undefined ? undefined : nearest(sameFile.filter((d) => d.looseFingerprint === loosePrint)));

  if (match !== undefined) {
    return match.startLine === line ? { kind: "exact", live: match } : { kind: "shifted", live: match, recordedLine: line };
  }
  return { kind: "recorded", fileId, line, column: recorded?.startColumn };
}
