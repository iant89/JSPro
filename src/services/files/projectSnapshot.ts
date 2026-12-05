import type { VirtualFile } from "../../types/protocol";
import type { FileService } from "./FileService";

/** The active project's files with their live (possibly unsaved) content, as sent to the Compiler worker. */
export function snapshotProjectFiles(files: FileService): VirtualFile[] {
  const out: VirtualFile[] = [];
  for (const node of files.nodesOf(files.activeProjectId)) {
    if (node.kind !== "file") continue;
    out.push({ fileId: node.id, path: files.pathOf(node.id) ?? node.name, content: node.content });
  }
  return out;
}
