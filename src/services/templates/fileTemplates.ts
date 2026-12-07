import { createMetadataBlock } from "../export/userscriptMetadata";
import type { FileTemplate } from "./types";

/** `my-widget` / `my widget` → `MyWidget`; falls back to `Component` for names with no usable letters. */
export function toPascalCase(baseName: string): string {
  const parts = baseName.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const joined = parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
  const safe = /^[0-9]/.test(joined) ? `_${joined}` : joined;
  return safe === "" ? "Component" : safe;
}

const REACT_NOTE = `// JSPro ships no React: this imports it from a CDN, so running it needs the network.\n`;

const userscript = (lang: "js" | "ts") => (baseName: string): string =>
  `${createMetadataBlock({ name: baseName.replace(/\.user$/i, ""), match: "https://example.com/*" }, "\n")}\n\n` +
  (lang === "ts"
    ? `(() => {\n  "use strict";\n  const title: string = document.title;\n  console.log("Userscript running on", title);\n})();\n`
    : `(() => {\n  "use strict";\n  console.log("Userscript running on", document.title);\n})();\n`);

export const FILE_TEMPLATES: readonly FileTemplate[] = [
  { id: "blank", title: "Blank", description: "An empty file.", extension: "", group: "Scripts", content: () => "" },
  {
    id: "ts-module",
    title: "TypeScript module",
    description: "A typed function with an export.",
    extension: ".ts",
    group: "Scripts",
    content: () => `export function add(a: number, b: number): number {\n  return a + b;\n}\n`,
  },
  {
    id: "js-module",
    title: "JavaScript module",
    description: "A function with an export.",
    extension: ".js",
    group: "Scripts",
    content: () =>
      `/**\n * @param {number} a\n * @param {number} b\n * @returns {number}\n */\nexport function add(a, b) {\n  return a + b;\n}\n`,
  },
  {
    id: "ts-class",
    title: "TypeScript class",
    description: "An exported class with a constructor and a method.",
    extension: ".ts",
    group: "Scripts",
    content: (baseName) => {
      const name = toPascalCase(baseName);
      return `export class ${name} {\n  constructor(private readonly name: string) {}\n\n  greet(): string {\n    return \`Hello, \${this.name}!\`;\n  }\n}\n`;
    },
  },
  {
    id: "react-tsx",
    title: "React component (TSX)",
    description: "A function component. React comes from a CDN, so it needs the network.",
    extension: ".tsx",
    group: "Web",
    content: (baseName) => {
      const name = toPascalCase(baseName);
      return `${REACT_NOTE}import React from "https://esm.sh/react@19";\n\nexport function ${name}({ label = "Hello" }: { label?: string }) {\n  return <p>{label} from ${name}</p>;\n}\n`;
    },
  },
  {
    id: "react-jsx",
    title: "React component (JSX)",
    description: "A function component. React comes from a CDN, so it needs the network.",
    extension: ".jsx",
    group: "Web",
    content: (baseName) => {
      const name = toPascalCase(baseName);
      return `${REACT_NOTE}import React from "https://esm.sh/react@19";\n\nexport function ${name}({ label = "Hello" }) {\n  return <p>{label} from ${name}</p>;\n}\n`;
    },
  },
  {
    id: "html-page",
    title: "HTML page",
    description: "A page that links styles.css and loads main.ts as a module.",
    extension: ".html",
    group: "Web",
    content: () =>
      `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1" />\n    <title>Untitled</title>\n    <link rel="stylesheet" href="styles.css" />\n  </head>\n  <body>\n    <h1>Hello</h1>\n    <script type="module" src="main.ts"></script>\n  </body>\n</html>\n`,
  },
  {
    id: "css",
    title: "CSS stylesheet",
    description: "A small reset and base styles.",
    extension: ".css",
    group: "Web",
    content: () =>
      `*,\n*::before,\n*::after {\n  box-sizing: border-box;\n}\n\nbody {\n  margin: 0;\n  font-family: system-ui, sans-serif;\n  line-height: 1.5;\n}\n`,
  },
  {
    id: "web-script",
    title: "Web page script",
    description: "TypeScript that runs once the DOM is ready.",
    extension: ".ts",
    group: "Web",
    content: () =>
      `function ready(fn: () => void): void {\n  if (document.readyState === "loading") {\n    document.addEventListener("DOMContentLoaded", fn, { once: true });\n  } else {\n    fn();\n  }\n}\n\nready(() => {\n  document.body.append("DOM is ready");\n});\n`,
  },
  {
    id: "json",
    title: "JSON object",
    description: "A small JSON document.",
    extension: ".json",
    group: "Data",
    content: () => `{\n  "name": "example",\n  "values": [1, 2, 3]\n}\n`,
  },
  {
    id: "userscript-js",
    title: "Userscript (JavaScript)",
    description: "A .user.js file with a metadata block.",
    extension: ".user.js",
    group: "Userscripts",
    content: userscript("js"),
  },
  {
    id: "userscript-ts",
    title: "Userscript (TypeScript)",
    description: "A TypeScript file with a userscript metadata block.",
    extension: ".ts",
    group: "Userscripts",
    content: userscript("ts"),
  },
];

/**
 * Templates to offer for what the user has typed. No extension: all of them.
 * With one (`ts` or `.ts`): Blank plus the templates whose suffix ends with it.
 */
export function fileTemplatesFor(extension?: string): FileTemplate[] {
  const typed = (extension ?? "").trim().toLowerCase().replace(/^\.?/, ".");
  if (typed === ".") return [...FILE_TEMPLATES];
  return FILE_TEMPLATES.filter((t) => t.extension === "" || t.extension.toLowerCase().endsWith(typed));
}
