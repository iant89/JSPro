import type { FileService, NewFileEntry } from "../files/FileService";
import { checkName, hasSupportedExtension, nameKey, NAME_PROBLEM_MESSAGES } from "../files/names";
import { SUPPORTED_EXTENSIONS } from "../../types/project";
import type { FileId, ProjectId } from "../../types/ids";
import { decodeSource, NotUtf8Error } from "../export/sourceCodec";

export interface PickedFile {
  name: string;
  bytes: Uint8Array;
}

export interface ImportedFile {
  /** Name in the project, which differs from `originalName` when it had to be made unique. */
  name: string;
  originalName: string;
}

export interface ImportResult {
  imported: ImportedFile[];
  /** Files that were not imported, with the reason. */
  skipped: { name: string; reason: string }[];
  /** Ids of created files in import order (for opening them). */
  createdIds: FileId[];
}

/** `a.js` -> `a (2).js`. Never overwrites: an import cannot destroy existing work. */
function numbered(name: string, n: number): string {
  const dot = name.lastIndexOf(".");
  return `${name.slice(0, dot)} (${n})${name.slice(dot)}`;
}

/** Comma-separated list for `<input accept>`. */
export const IMPORT_ACCEPT = SUPPORTED_EXTENSIONS.join(",");

/**
 * Imports local files into the root of a project. Contents are decoded as strict UTF-8 and stored
 * unchanged (BOM and line endings included). Unsupported or non-UTF-8 files are skipped and
 * reported, never altered. A name that already exists gets a numeric suffix instead of replacing it.
 */
export async function importFiles(
  files: FileService,
  projectId: ProjectId,
  picked: readonly PickedFile[],
): Promise<ImportResult> {
  const skipped: ImportResult["skipped"] = [];
  const taken = new Set<string>();
  for (const n of files.nodesOf(projectId)) if (n.parentId === null) taken.add(nameKey(n.name));

  const entries: NewFileEntry[] = [];
  const imported: ImportedFile[] = [];
  for (const file of picked) {
    const problem = checkName(file.name, "file");
    if (problem !== null) {
      const reason = problem === "unsupported-extension" && !hasSupportedExtension(file.name)
        ? `unsupported file type (supported: ${SUPPORTED_EXTENSIONS.join(", ")})`
        : NAME_PROBLEM_MESSAGES[problem];
      skipped.push({ name: file.name, reason });
      continue;
    }
    let content: string;
    try {
      content = decodeSource(file.bytes);
    } catch (e) {
      if (!(e instanceof NotUtf8Error)) throw e;
      skipped.push({ name: file.name, reason: "not a UTF-8 text file, so it cannot be imported without changing it" });
      continue;
    }
    let name = file.name;
    for (let n = 2; taken.has(nameKey(name)); n++) name = numbered(file.name, n);
    taken.add(nameKey(name));
    entries.push({ path: name, content });
    imported.push({ name, originalName: file.name });
  }
  if (entries.length === 0) return { imported, skipped, createdIds: [] };
  const created = await files.createFromPaths(projectId, entries);
  return { imported, skipped, createdIds: created.map((f) => f.id) };
}
