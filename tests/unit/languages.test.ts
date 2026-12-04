import { describe, expect, it } from "vitest";
import { languageForFileName } from "../../src/components/Editor/languages";

describe("languageForFileName", () => {
  it.each([
    ["a.js", "javascript"],
    ["a.mjs", "javascript"],
    ["a.cjs", "javascript"],
    ["a.jsx", "jsx"],
    ["a.ts", "typescript"],
    ["Counter.TSX", "tsx"],
    ["data.json", "json"],
    ["index.html", "html"],
    ["styles.css", "css"],
    ["README", "plaintext"],
    ["notes.txt", "plaintext"],
  ])("%s -> %s", (name, language) => {
    expect(languageForFileName(name)).toBe(language);
  });
});
