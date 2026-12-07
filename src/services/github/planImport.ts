import { SUPPORTED_EXTENSIONS } from "../../types/project";
import { checkName, hasSupportedExtension, nameKey, NAME_PROBLEM_MESSAGES } from "../files/names";
import { GitHubError, SUBFOLDER_HINT } from "./errors";
import type { ImportPlan, PlanEntry, SkippedFile, TreeEntry } from "./types";

export const MAX_FILES = 300;
export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const MAX_PATH_LENGTH = 1024;

export interface PlanContext {
  owner: string;
  repo: string;
  commitSha: string;
}

/** Normalises a user-typed subfolder: no leading/trailing slashes. */
export function cleanSubdir(subdir: string): string {
  return subdir.split("/").filter((s) => s !== "").join("/");
}

/** Folders that contain at least one tree entry, for the subfolder picker. */
export function listFolders(tree: readonly TreeEntry[]): string[] {
  return tree.filter((e) => e.type === "tree").map((e) => e.path);
}

/**
 * Decides, before any download, which files to import. Every file that is not imported is listed in
 * `skipped` with a reason; nothing is dropped silently. Over a cap the plan is refused.
 */
export function planImport(tree: readonly TreeEntry[], context: PlanContext, options: { subdir?: string } = {}): ImportPlan {
  const subdir = cleanSubdir(options.subdir ?? "");
  const prefix = subdir === "" ? "" : `${subdir}/`;
  const entries: PlanEntry[] = [];
  const skipped: SkippedFile[] = [];
  const fileKeys = new Set<string>();
  const folderKeys = new Set<string>();
  let bytes = 0;

  for (const e of tree) {
    if (e.type === "tree") continue;
    if (prefix !== "" && !e.path.startsWith(prefix)) continue;
    const path = e.path.slice(prefix.length);
    if (path === "") continue;
    const skip = (reason: string) => skipped.push({ name: path, reason });

    if (e.type === "commit") {
      skip("Git submodule (its files live in another repository)");
      continue;
    }
    if (e.mode === "120000") {
      skip("symbolic link");
      continue;
    }
    const parts = path.split("/");
    let nameProblem: string | null = null;
    for (let i = 0; i < parts.length && nameProblem === null; i++) {
      const last = i === parts.length - 1;
      const problem = checkName(parts[i]!, last ? "file" : "folder");
      if (problem === null) continue;
      nameProblem =
        problem === "unsupported-extension" && !hasSupportedExtension(parts[i]!)
          ? `unsupported file type (supported: ${SUPPORTED_EXTENSIONS.join(", ")})`
          : NAME_PROBLEM_MESSAGES[problem];
    }
    if (nameProblem === null && path.length > MAX_PATH_LENGTH) nameProblem = "the path is too long";
    if (nameProblem !== null) {
      skip(nameProblem);
      continue;
    }
    const size = e.size ?? 0;
    if (size > MAX_FILE_BYTES) {
      skip("larger than 1 MB");
      continue;
    }
    // Case-insensitive clashes, including a file that shares a name with a folder. First in tree order wins.
    const key = nameKey(path);
    const folderPrefixes = parts.slice(0, -1).map((_, i) => nameKey(parts.slice(0, i + 1).join("/")));
    if (fileKeys.has(key) || folderKeys.has(key) || folderPrefixes.some((k) => fileKeys.has(k))) {
      skip("its name clashes with another file when letters are compared without case");
      continue;
    }
    fileKeys.add(key);
    for (const k of folderPrefixes) folderKeys.add(k);
    entries.push({ path, sourcePath: e.path, blobSha: e.sha, size });
    bytes += size;
  }

  if (entries.length > MAX_FILES) {
    throw new GitHubError("too-large", `This would import ${entries.length} files; the limit is ${MAX_FILES}. ${SUBFOLDER_HINT}`);
  }
  if (bytes > MAX_TOTAL_BYTES) {
    throw new GitHubError("too-large", `This would import ${(bytes / 1048576).toFixed(1)} MB; the limit is 20 MB. ${SUBFOLDER_HINT}`);
  }
  return { ...context, subdir, entries, skipped, totals: { files: entries.length, bytes } };
}
