import type { HiddenWarnings, ProjectAnalysisDefault } from "./diagnostics";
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

/** Where an imported project came from. Used as the baseline for pushing changes back (P6C-05); no re-sync. */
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
  /**
   * Git blob SHA of every file imported (paths relative to the project root). The baseline for
   * "what changed" when pushing. Absent on projects imported before push existed.
   */
  files?: { path: string; sha: string }[];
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
  /** How JavaScript files are analyzed (P6D-02). Absent means `"javascript"`; TypeScript files are always strict. */
  analysisMode?: ProjectAnalysisDefault;
  /** Warnings hidden from the Problems tab, editor and counts. Absent means none are hidden. */
  hiddenWarnings?: HiddenWarnings;
}

/** Persisted per-file editor view state (undo history is session-only). */
export interface EditorViewSnapshot {
  fileId: FileId;
  selectionAnchor: number;
  selectionHead: number;
  scrollTop: number;
}
