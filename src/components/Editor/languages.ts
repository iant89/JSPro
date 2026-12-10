import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import type { Extension } from "@codemirror/state";
import type { FileLanguage } from "../../types/project";

export { languageForFileName } from "../../utils/fileLanguage";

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
