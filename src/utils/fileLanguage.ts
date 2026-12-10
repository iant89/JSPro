import type { FileLanguage } from "../types/project";

/**
 * Maps a file name to the language JSPro treats it as (PROMPT.md section 7 extensions).
 * Pure and case-insensitive, so the worker, the main thread and CodeMirror glue all agree.
 */
export function languageForFileName(name: string): FileLanguage {
  const dot = name.lastIndexOf(".");
  const ext = dot < 0 ? "" : name.slice(dot).toLowerCase();
  switch (ext) {
    case ".js":
    case ".mjs":
    case ".cjs":
      return "javascript";
    case ".jsx":
      return "jsx";
    case ".ts":
      return "typescript";
    case ".tsx":
      return "tsx";
    case ".json":
      return "json";
    case ".html":
    case ".htm":
      return "html";
    case ".css":
      return "css";
    default:
      return "plaintext";
  }
}
