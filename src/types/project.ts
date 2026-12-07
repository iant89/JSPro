import type { FileId, ProjectId } from "./ids";

export type FileLanguage =
  | "javascript"
  | "typescript"
  | "jsx"
  | "tsx"
  | "json"
  | "html"
  | "css"
  | "plaintext";

/** Extensions JSPro can open, per PROMPT.md section 7. */
export const SUPPORTED_EXTENSIONS = [
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".jsx",
  ".html",
  ".css",
  ".json",
] as const;
export type SupportedExtension = (typeof SUPPORTED_EXTENSIONS)[number];

interface NodeBase {
  id: FileId;
  projectId: ProjectId;
  /** null for nodes at the project root. */
  parentId: FileId | null;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface FolderNode extends NodeBase {
  kind: "folder";
}

export interface FileNode extends NodeBase {
  kind: "file";
  /** Exact source text. Never reformatted by JSPro. */
  content: string;
}

export type ProjectNode = FileNode | FolderNode;

/** Where an imported project came from. Recorded only; no re-sync or push (P6B-04). */
export interface ProjectSource {
  kind: "github";
  owner: string;
  repo: string;
  /** Branch, tag or ref as the user entered it. */
  ref: string;
  /** Commit the files were downloaded from. */
  commitSha: string;
  /** Subfolder imported, or "" for the whole repository. */
  path: string;
  importedAt: number;
}

export interface Project {
  id: ProjectId;
  name: string;
  /** File run by "Run" when the active file is not executable. */
  entryFileId: FileId | null;
  createdAt: number;
  updatedAt: number;
  /** Set for projects created by GitHub import. Optional: older records have none. */
  source?: ProjectSource;
}

/** Persisted per-file editor view state (undo history is session-only). */
export interface EditorViewSnapshot {
  fileId: FileId;
  selectionAnchor: number;
  selectionHead: number;
  scrollTop: number;
}
