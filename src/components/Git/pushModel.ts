import type { FileService } from "../../services/files/FileService";
import type { FileId } from "../../types/ids";
import { GitHubError } from "../../services/github";
import type { LocalFile } from "../../services/github/push";
import { VaultError } from "../../services/vault/VaultClient";

/** The active project's files with their current text, keyed by project path. */
export function localFiles(files: FileService): { files: LocalFile[]; idByPath: Map<string, FileId> } {
  const out: LocalFile[] = [];
  const idByPath = new Map<string, FileId>();
  for (const node of files.nodesOf(files.activeProjectId)) {
    if (node.kind !== "file") continue;
    const path = files.pathOf(node.id) ?? node.name;
    out.push({ path, content: node.content });
    idByPath.set(path, node.id);
  }
  return { files: out, idByPath };
}

/** Plain-words text for any failure in the dialog. Never includes a token, a password or a URL. */
export function pushErrorText(e: unknown): string {
  if (e instanceof GitHubError) return e.message;
  if (e instanceof VaultError) {
    if (e.code === "wrong-password") {
      return e.attemptsLeft !== undefined ? `Wrong password. ${e.attemptsLeft} ${e.attemptsLeft === 1 ? "attempt" : "attempts"} left before the vault is erased.` : "Wrong password.";
    }
    if (e.code === "locked") return "The credential vault is locked. Unlock it to use a saved token.";
    return e.message;
  }
  if (e instanceof Error && e.name === "ProjectServiceError") return e.message;
  return "Something went wrong. Check storage and try again.";
}

export const STAGE_TEXT: Readonly<Record<string, string>> = {
  checking: "Checking the branch on GitHub…",
  uploading: "Uploading changed files…",
  committing: "Creating the commit…",
  updating: "Updating the branch…",
  "pull-request": "Opening the pull request…",
};

/** A new-branch name that is unlikely to exist yet. */
export function suggestBranchName(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `jspro/changes-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
}
