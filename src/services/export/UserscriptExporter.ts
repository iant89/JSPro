import { parseUserscript, removeMetadata } from "./userscriptMetadata";
import { fileBytes, safeDownloadName } from "./ProjectExporter";

/** MIME type of every userscript payload. */
export const USERSCRIPT_MIME = "text/javascript;charset=utf-8";

/**
 * True when the userscript exports apply to a file with this name. Kept in one place so P6-06 can
 * widen it to `.ts`, `.tsx` and `.jsx`.
 */
export function isUserscriptSourceName(name: string): boolean {
  return /\.(js|mjs)$/i.test(name);
}

/** File name minus `.user.js`, else minus its last extension. */
export function userscriptBaseName(name: string): string {
  if (/\.user\.js$/i.test(name)) return name.slice(0, -".user.js".length);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

export type UserscriptExportKind = "js" | "userJs" | "withoutMetadata";

export interface UserscriptExport {
  filename: string;
  blob: Blob;
  /** The exact text behind the blob. */
  text: string;
}

export function hasMetadataBlock(source: string): boolean {
  return parseUserscript(source) !== null;
}

/**
 * Builds one export payload, or null when it does not apply (no metadata block for `userJs` and
 * `withoutMetadata`). JS and `.user.js` carry the exact source; no formatting, no byte changes.
 */
export function buildUserscriptExport(
  kind: UserscriptExportKind,
  fileName: string,
  source: string,
): UserscriptExport | null {
  const base = safeDownloadName(userscriptBaseName(fileName), "userscript");
  let text: string;
  let filename: string;
  if (kind === "js") {
    text = source;
    filename = `${base}.js`;
  } else if (kind === "userJs") {
    if (!hasMetadataBlock(source)) return null;
    text = source;
    filename = `${base}.user.js`;
  } else {
    if (!hasMetadataBlock(source)) return null;
    text = removeMetadata(source);
    filename = `${base}.js`;
  }
  return { filename, text, blob: new Blob([fileBytes(text)], { type: USERSCRIPT_MIME }) };
}
