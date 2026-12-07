import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import type { Extension } from "@codemirror/state";
import type { FileLanguage } from "../../types/project";

/** Maps a file name to the language JSPro treats it as (PROMPT.md section 7 extensions). */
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

/** Official `@codemirror/lang-*` extension for a language; none for plain text. */
export function languageExtension(language: FileLanguage): Extension {
  switch (language) {
    case "javascript":
      return javascript();
    case "jsx":
      return javascript({ jsx: true });
    case "typescript":
      return javascript({ typescript: true });
    case "tsx":
      return javascript({ jsx: true, typescript: true });
    case "json":
      return json();
    case "html":
      return html();
    case "css":
      return css();
    case "plaintext":
      return [];
  }
}

/** Languages the Compiler worker can complete (JavaScript and TypeScript, with or without JSX). */
export function isScriptLanguage(language: FileLanguage): boolean {
  return language === "javascript" || language === "jsx" || language === "typescript" || language === "tsx";
}
