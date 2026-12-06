import type { Diagnostic } from "../../types/diagnostics";
import type { TimelineEventType } from "../../types/timeline";

/** One transition between two analyses, before it becomes a persisted timeline event. */
export interface DiagnosticChange {
  eventType: Exclude<TimelineEventType, "analysis-completed">;
  previous?: Diagnostic;
  current?: Diagnostic;
}

function byPosition(a: Diagnostic, b: Diagnostic): number {
  return (a.startLine ?? 0) - (b.startLine ?? 0) || (a.startColumn ?? 0) - (b.startColumn ?? 0) || a.id.localeCompare(b.id);
}

/** Pairs each removed diagnostic with at most one added diagnostic that `match` accepts. */
function pairUp(
  removed: Diagnostic[],
  added: Diagnostic[],
  match: (r: Diagnostic, a: Diagnostic) => boolean,
): Array<[Diagnostic, Diagnostic]> {
  const pairs: Array<[Diagnostic, Diagnostic]> = [];
  for (let i = 0; i < removed.length; ) {
    const r = removed[i]!;
    const j = added.findIndex((a) => match(r, a));
    if (j < 0) {
      i++;
      continue;
    }
    pairs.push([r, added[j]!]);
    removed.splice(i, 1);
    added.splice(j, 1);
  }
  return pairs;
}

/**
 * Compares two analyses and names what happened to each diagnostic. Pure.
 *
 * Diagnostic ids are `fingerprint:occurrence`, so an unchanged problem has the same id in both
 * lists. What is left over is matched in this order, each diagnostic used once:
 *  1. `location-changed`: equal bucket-free fingerprint (only the 20-line bucket differs);
 *  2. `severity-changed`: same file, code, message and start, different category;
 *  3. `changed`: same file, code and start line, different message or statement text;
 *  4. otherwise `resolved`, or `created`, or `reintroduced` when `everResolved` has the fingerprint.
 *
 * `everResolved` is updated in place with the fingerprints that were truly resolved.
 */
export function diffDiagnostics(
  prev: readonly Diagnostic[],
  next: readonly Diagnostic[],
  everResolved: Set<string>,
): DiagnosticChange[] {
  const prevIds = new Set(prev.map((d) => d.id));
  const nextIds = new Set(next.map((d) => d.id));
  const removed = prev.filter((d) => !nextIds.has(d.id)).sort(byPosition);
  const added = next.filter((d) => !prevIds.has(d.id)).sort(byPosition);
  const out: DiagnosticChange[] = [];

  const sameFile = (r: Diagnostic, a: Diagnostic) => r.fileId === a.fileId;
  for (const [previous, current] of pairUp(
    removed,
    added,
    (r, a) => sameFile(r, a) && r.looseFingerprint !== undefined && r.looseFingerprint === a.looseFingerprint,
  )) {
    out.push({ eventType: "location-changed", previous, current });
  }
  for (const [previous, current] of pairUp(
    removed,
    added,
    (r, a) =>
      sameFile(r, a) &&
      r.category !== a.category &&
      r.code === a.code &&
      r.message === a.message &&
      r.startLine === a.startLine &&
      r.startColumn === a.startColumn,
  )) {
    out.push({ eventType: "severity-changed", previous, current });
  }
  for (const [previous, current] of pairUp(
    removed,
    added,
    (r, a) => sameFile(r, a) && r.code !== undefined && r.code === a.code && r.startLine !== undefined && r.startLine === a.startLine,
  )) {
    out.push({ eventType: "changed", previous, current });
  }
  for (const previous of removed) {
    everResolved.add(previous.fingerprint);
    out.push({ eventType: "resolved", previous });
  }
  for (const current of added) {
    out.push({ eventType: everResolved.has(current.fingerprint) ? "reintroduced" : "created", current });
  }
  return out;
}
