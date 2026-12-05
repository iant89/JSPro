import type { FileId } from "../../types/ids";
import type { ProjectNode } from "../../types/project";
import { encodeSource } from "./sourceCodec";

const MIME_BY_EXTENSION: Record<string, string> = {
  js: "text/javascript",
  mjs: "text/javascript",
  cjs: "text/javascript",
  jsx: "text/javascript",
  ts: "text/plain",
  tsx: "text/plain",
  html: "text/html",
  css: "text/css",
  json: "application/json",
};

/** Bytes of one file, exactly as stored. No formatting, no line-ending or BOM changes. */
export function fileBytes(content: string): Uint8Array<ArrayBuffer> {
  return encodeSource(content) as Uint8Array<ArrayBuffer>;
}

export function exportFileBlob(name: string, content: string): Blob {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return new Blob([fileBytes(content)], { type: `${MIME_BY_EXTENSION[ext] ?? "text/plain"};charset=utf-8` });
}

/** Makes a name safe as a download filename without changing ordinary names. */
export function safeDownloadName(name: string, fallback: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim().replace(/\.+$/, "");
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * Builds a ZIP of a project's tree: files at their paths, empty folders as folder entries.
 * File bytes are the stored source encoded as UTF-8, untouched. Entry dates come from each node's
 * `updatedAt`, so the archive does not depend on the export time.
 */
export async function buildProjectZip(nodes: readonly ProjectNode[]): Promise<Blob> {
  const byId = new Map<FileId, ProjectNode>(nodes.map((n) => [n.id, n]));
  const pathOf = (node: ProjectNode): string => {
    const parts: string[] = [];
    let cur: ProjectNode | undefined = node;
    for (let guard = 0; cur !== undefined && guard < 1000; guard++) {
      parts.unshift(cur.name);
      cur = cur.parentId === null ? undefined : byId.get(cur.parentId);
    }
    return parts.join("/");
  };
  // Loaded on demand so the editor bundle does not carry it.
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const ordered = [...nodes].sort((a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name));
  for (const node of ordered) {
    const date = new Date(node.updatedAt);
    if (node.kind === "folder") {
      zip.file(`${pathOf(node)}/`, null, { dir: true, date });
    } else {
      zip.file(pathOf(node), fileBytes(node.content), { date, createFolders: false, binary: true });
    }
  }
  return zip.generateAsync({ type: "blob", compression: "DEFLATE", mimeType: "application/zip" });
}
