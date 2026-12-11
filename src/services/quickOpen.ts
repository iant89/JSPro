export interface QuickOpenEntry {
  id: string;
  name: string;
  /** Slash-separated path from the project root. */
  path: string;
}

/** True when every character of `query` appears in `text` in order (case-insensitive). */
function isSubsequence(query: string, text: string): boolean {
  let i = 0;
  for (let j = 0; j < text.length && i < query.length; j++) if (text[j] === query[i]) i++;
  return i === query.length;
}

/** 0 = best. Name matches beat path matches; prefix beats substring beats subsequence. */
function rank(entry: QuickOpenEntry, q: string): number {
  const name = entry.name.toLowerCase();
  const path = entry.path.toLowerCase();
  if (name.startsWith(q)) return 0;
  if (name.includes(q)) return 1;
  if (path.includes(q)) return 2;
  if (isSubsequence(q, name)) return 3;
  if (isSubsequence(q, path)) return 4;
  return -1;
}

/** Files matching `query`, best first (stable by path within a rank). An empty query lists everything by path. */
export function filterQuickOpen(entries: readonly QuickOpenEntry[], query: string): QuickOpenEntry[] {
  const q = query.trim().toLowerCase();
  const byPath = [...entries].sort((a, b) => a.path.localeCompare(b.path));
  if (q === "") return byPath;
  return byPath
    .map((entry) => ({ entry, score: rank(entry, q) }))
    .filter((r) => r.score >= 0)
    .sort((a, b) => a.score - b.score)
    .map((r) => r.entry);
}
