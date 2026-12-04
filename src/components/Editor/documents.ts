import { asFileId, type FileId } from "../../types/ids";

export interface EditorDocument {
  id: FileId;
  name: string;
  content: string;
}

/**
 * What the editor needs from a file store. Phase 3 (P3-02 FileService) will
 * provide a persistent implementation; until then the editor runs against the
 * in-memory source below.
 */
export interface DocumentSource {
  list(): EditorDocument[];
  get(id: FileId): EditorDocument | undefined;
  /** Called with the full text whenever the user edits a document. */
  update(id: FileId, content: string): void;
}

export function createInMemoryDocuments(seed: readonly EditorDocument[]): DocumentSource {
  const docs = new Map<FileId, EditorDocument>(seed.map((d) => [d.id, { ...d }]));
  return {
    list: () => [...docs.values()],
    get: (id) => docs.get(id),
    update(id, content) {
      const doc = docs.get(id);
      if (doc !== undefined) doc.content = content;
    },
  };
}

const longScript = Array.from(
  { length: 60 },
  (_, i) => `export function step${i + 1}(n) {\n  // line marker ${i + 1}\n  return n + ${i + 1};\n}\n`,
).join("\n");

/**
 * Scratch documents that exist only in memory so the editor is usable before
 * the file/project services land. They are not persisted and disappear on reload.
 */
export const SCRATCH_DOCUMENTS: readonly EditorDocument[] = [
  { id: asFileId("scratch-steps-js"), name: "steps.js", content: `// Scratch file (in memory only)\n${longScript}` },
  {
    id: asFileId("scratch-math-ts"),
    name: "math.ts",
    content: `export function clamp(value: number, min: number, max: number): number {\n  return Math.min(max, Math.max(min, value));\n}\n\nexport interface Point {\n  x: number;\n  y: number;\n}\n`,
  },
  {
    id: asFileId("scratch-counter-tsx"),
    name: "Counter.tsx",
    content: `type Props = { label: string };\n\nexport function Counter({ label }: Props) {\n  return <button type="button">{label}</button>;\n}\n`,
  },
  {
    id: asFileId("scratch-view-jsx"),
    name: "view.jsx",
    content: `export const view = <main className="app"><h1>Hello</h1></main>;\n`,
  },
  {
    id: asFileId("scratch-index-html"),
    name: "index.html",
    content: `<!doctype html>\n<html>\n  <head>\n    <link rel="stylesheet" href="styles.css" />\n  </head>\n  <body>\n    <h1>Hello</h1>\n  </body>\n</html>\n`,
  },
  {
    id: asFileId("scratch-styles-css"),
    name: "styles.css",
    content: `body {\n  margin: 0;\n  font-family: system-ui, sans-serif;\n}\n`,
  },
  {
    id: asFileId("scratch-data-json"),
    name: "data.json",
    content: `{\n  "name": "jspro",\n  "items": [1, 2, 3]\n}\n`,
  },
];
