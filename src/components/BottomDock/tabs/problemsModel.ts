import type { Diagnostic, DiagnosticCategory } from "../../../types/diagnostics";
import type { FileId } from "../../../types/ids";
import type { SeverityFilter } from "../../../app/slices/diagnostics";

export interface ProblemGroup {
  fileId: FileId;
  path: string;
  items: Diagnostic[];
}

/** Applies the severity filter and groups by file, ordered by path. Order inside a file is kept (position order). */
export function groupProblems(
  items: readonly Diagnostic[],
  filter: SeverityFilter,
  pathOf: (id: FileId) => string | undefined,
): ProblemGroup[] {
  const groups = new Map<FileId, ProblemGroup>();
  for (const d of items) {
    if (!filter[d.category]) continue;
    let group = groups.get(d.fileId);
    if (group === undefined) {
      group = { fileId: d.fileId, path: pathOf(d.fileId) ?? "(deleted file)", items: [] };
      groups.set(d.fileId, group);
    }
    group.items.push(d);
  }
  return [...groups.values()].sort((a, b) => a.path.localeCompare(b.path));
}

export const SEVERITIES: ReadonlyArray<{ category: DiagnosticCategory; label: string; plural: string }> = [
  { category: "error", label: "Error", plural: "Errors" },
  { category: "warning", label: "Warning", plural: "Warnings" },
  { category: "information", label: "Info", plural: "Info" },
];

export function locationText(d: Diagnostic): string {
  return d.startLine !== undefined && d.startColumn !== undefined ? `${d.startLine}:${d.startColumn}` : "";
}
