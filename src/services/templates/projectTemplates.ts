import type { NewFileEntry } from "../files/FileService";
import { createMetadataBlock } from "../export/userscriptMetadata";
import type { ProjectTemplate } from "./types";

const template = (
  id: string,
  title: string,
  description: string,
  entryPath: string | null,
  entries: readonly NewFileEntry[],
): ProjectTemplate => ({ id, title, description, entryPath, files: () => entries.map((e) => ({ ...e })) });

/** Byte-for-byte what a first run has always created. Needed at startup, so it has no heavy imports. */
export const STARTER_TEMPLATE: ProjectTemplate = template(
  "starter",
  "Starter",
  "A TypeScript file, an HTML page and a stylesheet.",
  "main.ts",
  [
    {
      path: "main.ts",
      content: `// Welcome to JSPro\nconst greeting: string = "Hello, JSPro!";\nconsole.log(greeting);\n`,
    },
    {
      path: "index.html",
      content: `<!doctype html>\n<html>\n  <head>\n    <link rel="stylesheet" href="styles.css" />\n  </head>\n  <body>\n    <h1>Hello</h1>\n  </body>\n</html>\n`,
    },
    { path: "styles.css", content: `body {\n  margin: 0;\n  font-family: system-ui, sans-serif;\n}\n` },
  ],
);

export const PROJECT_TEMPLATES: readonly ProjectTemplate[] = [
  template("empty", "Empty", "No files.", null, []),
  STARTER_TEMPLATE,
  template("ts-console", "TypeScript console", "A script that logs to the console.", "main.ts", [
    {
      path: "main.ts",
      content: `import { sum } from "./math";\n\nconst numbers: number[] = [1, 2, 3, 4];\nconsole.log("Sum:", sum(numbers));\n`,
    },
    {
      path: "math.ts",
      content: `export function sum(values: readonly number[]): number {\n  return values.reduce((total, v) => total + v, 0);\n}\n`,
    },
  ]),
  template("web-page", "Web page", "HTML, CSS and TypeScript that runs in the preview.", "index.html", [
    {
      path: "index.html",
      content: `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1" />\n    <title>Web page</title>\n    <link rel="stylesheet" href="styles.css" />\n  </head>\n  <body>\n    <h1 id="title">Hello</h1>\n    <button id="count" type="button">Clicked 0 times</button>\n    <script type="module" src="main.ts"></script>\n  </body>\n</html>\n`,
    },
    {
      path: "styles.css",
      content: `*,\n*::before,\n*::after {\n  box-sizing: border-box;\n}\n\nbody {\n  margin: 0;\n  padding: 16px;\n  font-family: system-ui, sans-serif;\n}\n\nbutton {\n  min-height: 44px;\n  padding: 0 16px;\n  font-size: 16px;\n}\n`,
    },
    {
      path: "main.ts",
      content: `const button = document.querySelector<HTMLButtonElement>("#count");\nlet clicks = 0;\n\nbutton?.addEventListener("click", () => {\n  clicks += 1;\n  button.textContent = \`Clicked \${clicks} times\`;\n});\n`,
    },
  ]),
  template("userscript", "Userscript", "A userscript with a metadata block.", "script.user.js", [
    {
      path: "script.user.js",
      content: `${createMetadataBlock({ name: "My userscript", match: "https://example.com/*" }, "\n")}\n\n(() => {\n  "use strict";\n  console.log("Userscript running on", document.title);\n})();\n`,
    },
  ]),
  template("react-cdn", "React via CDN", "React 19 from esm.sh. Needs the network to run.", "index.html", [
    {
      path: "index.html",
      content: `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1" />\n    <title>React app</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="main.tsx"></script>\n  </body>\n</html>\n`,
    },
    {
      path: "App.tsx",
      content: `// JSPro ships no React: it is imported from a CDN, so running this needs the network.\nimport React, { useState } from "https://esm.sh/react@19";\n\nexport function App() {\n  const [count, setCount] = useState(0);\n  return (\n    <button type="button" onClick={() => setCount(count + 1)}>\n      Clicked {count} times\n    </button>\n  );\n}\n`,
    },
    {
      path: "main.tsx",
      content: `import React from "https://esm.sh/react@19";\nimport { createRoot } from "https://esm.sh/react-dom@19/client";\nimport { App } from "./App";\n\ncreateRoot(document.getElementById("root")!).render(<App />);\n`,
    },
  ]),
];
