import { isRunnable } from "../../utils/virtualPath";

export type EntryResolution = { ok: true; path: string } | { ok: false; reason: string };

/**
 * Chooses the file Run starts from. Order: the configured entry file; else the active file when it
 * is runnable; else `main.ts`/`main.js`; else the first runnable file by path.
 * A configured entry that is missing or not runnable is reported, never silently replaced.
 */
export function resolveEntry(paths: readonly string[], configured: string, activePath: string | null): EntryResolution {
  if (configured !== "") {
    if (!paths.includes(configured)) return { ok: false, reason: `Entry file "${configured}" does not exist.` };
    if (!isRunnable(configured)) return { ok: false, reason: `Entry file "${configured}" is not a runnable file type.` };
    return { ok: true, path: configured };
  }
  if (activePath !== null && isRunnable(activePath)) return { ok: true, path: activePath };
  for (const name of ["main.ts", "main.js", "main.mjs", "main.tsx", "main.jsx"]) {
    if (paths.includes(name)) return { ok: true, path: name };
  }
  const first = [...paths].filter(isRunnable).sort()[0];
  if (first !== undefined) return { ok: true, path: first };
  return { ok: false, reason: "No runnable file (.ts, .tsx, .js, .jsx, .mjs, .cjs) in this project." };
}
