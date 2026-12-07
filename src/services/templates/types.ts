import type { NewFileEntry } from "../files/FileService";

export type FileTemplateGroup = "Scripts" | "Web" | "Data" | "Userscripts";

export interface FileTemplate {
  id: string;
  title: string;
  description: string;
  /** Suffix the template creates, including the dot (`.ts`, `.user.js`). Empty for Blank (any extension). */
  extension: string;
  group: FileTemplateGroup;
  /** Plain LF text. `baseName` is the file name without its extension; used only where the template names an export. */
  content(baseName: string): string;
}

export interface ProjectTemplate {
  id: string;
  title: string;
  description: string;
  /** Fresh entries on every call, so callers can't mutate the catalog. */
  files(): NewFileEntry[];
  /** Path of the file to run and open, or null for none. */
  entryPath: string | null;
}
