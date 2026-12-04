import type { Diagnostic } from "./diagnostics";
import type { FileId, ProjectId } from "./ids";

export type TimelineEventType =
  | "created"
  | "changed"
  | "resolved"
  | "reintroduced"
  | "severity-changed"
  | "location-changed"
  | "analysis-completed";

/** Shape defined in PROMPT.md section 12. */
export interface DiagnosticTimelineEvent {
  id: string;
  projectId: ProjectId;
  fileId: FileId;
  diagnosticFingerprint: string;
  eventType: TimelineEventType;
  timestamp: number;
  previousDiagnostic?: Diagnostic;
  currentDiagnostic?: Diagnostic;
  message: string;
}
