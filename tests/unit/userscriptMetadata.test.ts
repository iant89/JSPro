import { describe, expect, it } from "vitest";
import type { MetadataDirectiveInput } from "../../src/services/export/userscriptMetadata";
import {
  blockText,
  createMetadataBlock,
  findMetadataProblem,
  parseUserscript,
  removeMetadata,
  updateMetadata,
} from "../../src/services/export/userscriptMetadata";

const body = (eol: string) =>
  [
    "// ==UserScript==",
    "// @name         Demo",
    "// @namespace    https://example.com/",
    "// @version      1.0.0",
    "// @match        https://a.example/*",
    "// @match        https://b.example/*",
    "// @match        https://c.example/*",
    "// @grant        GM_getValue",
    "// @grant        GM_setValue",
    "// @noframes",
    "// @resource     css https://example.com/a.css",
    "// @name:fr      Démo",
    "// @x-custom     whatever",
    "//",
    "// plain comment",
    "// ==/UserScript==",
  ].join(eol);

const fixtures: Record<string, string> = {
  LF: body("\n") + "\nconsole.log(1);\n",
  CRLF: body("\r\n") + "\r\nconsole.log(1);\r\n",
  CR: body("\r") + "\rconsole.log(1);\r",
  BOM: "﻿" + body("\n") + "\ncode();\n",
  tabs: "// ==UserScript==\n// @name\tDemo\n// @version     \t 1\n//@match https://x/*\n// ==/UserScript==\nx\n",
  noSpacePrefix: "//==UserScript==\n//@name Demo\n//@noframes\n//==/UserScript==\n",
  indented: "  // ==UserScript==\n  // @name Demo\n  // ==/UserScript==\n",
  afterComment: "// leading\n/* c */\n" + body("\n") + "\nrest\n",
  noTrailingNewline: body("\n"),
  mixedEndings: "// ==UserScript==\r\n// @name A\n// @match B\r\n// ==/UserScript==\nz",
  secondBlockIgnored:
    "// ==UserScript==\n// @name First\n// ==/UserScript==\n// ==UserScript==\n// @name Second\n// ==/UserScript==\n",
  empty: "// ==UserScript==\n// ==/UserScript==\n",
};

describe("parseUserscript", () => {
  it("returns null without a block and for unterminated blocks", () => {
    expect(parseUserscript("console.log(1)\n")).toBeNull();
    expect(findMetadataProblem("console.log(1)\n")).toBeNull();
    const src = "// ==UserScript==\n// @name X\ncode\n";
    expect(parseUserscript(src)).toBeNull();
    expect(findMetadataProblem(src)).toEqual({ error: "unterminated", line: 0 });
  });

  it("parses directives, other lines, offsets and line numbers", () => {
    const src = fixtures.afterComment!;
    const m = parseUserscript(src)!;
    expect(m.startLine).toBe(2);
    expect(m.endLine).toBe(2 + 15);
    expect(src.slice(m.blockStart, m.blockEnd)).toBe(body("\n"));
    expect(m.lines).toHaveLength(14);
    expect(m.directives.map((d) => d.key)).toEqual([
      "name", "namespace", "version", "match", "match", "match", "grant", "grant",
      "noframes", "resource", "name:fr", "x-custom",
    ]);
    expect(m.directives.find((d) => d.key === "noframes")!.value).toBe("");
    expect(m.directives.find((d) => d.key === "resource")!.value).toBe("css https://example.com/a.css");
    expect(m.lines.filter((l) => l.kind === "other").map((l) => l.raw)).toEqual(["//", "// plain comment"]);
  });

  it("reports line endings and ignores a second block", () => {
    expect(parseUserscript(fixtures.CRLF!)!.lineEnding).toBe("\r\n");
    expect(parseUserscript(fixtures.CR!)!.lineEnding).toBe("\r");
    const m = parseUserscript(fixtures.secondBlockIgnored!)!;
    expect(m.directives.map((d) => d.value)).toEqual(["First"]);
  });

  it("keeps the BOM outside the block", () => {
    const m = parseUserscript(fixtures.BOM!)!;
    expect(m.blockStart).toBe(1);
  });

  it("accepts tabs, no-space prefixes and indentation", () => {
    expect(parseUserscript(fixtures.tabs!)!.directives.map((d) => [d.key, d.value])).toEqual([
      ["name", "Demo"], ["version", "1"], ["match", "https://x/*"],
    ]);
    expect(parseUserscript(fixtures.noSpacePrefix!)!.directives).toHaveLength(2);
    expect(parseUserscript(fixtures.indented!)!.directives).toHaveLength(1);
  });
});

describe("round trip", () => {
  for (const [name, src] of Object.entries(fixtures)) {
    it(`updateMetadata with parsed directives is identity: ${name}`, () => {
      expect(updateMetadata(src, parseUserscript(src)!.directives)).toBe(src);
    });
  }
  it("is identity for sources without a block", () => {
    expect(updateMetadata("a\r\nb", [])).toBe("a\r\nb");
    expect(removeMetadata("a\r\nb")).toBe("a\r\nb");
  });
});

describe("updateMetadata edits", () => {
  it("changes only the edited line (stale raw is reformatted)", () => {
    const src = fixtures.CRLF!;
    const dirs = parseUserscript(src)!.directives.map((d) =>
      d.key === "version" ? { ...d, value: "2.0.0" } : d,
    );
    const out = updateMetadata(src, dirs);
    expect(out).toBe(src.replace("// @version      1.0.0", "// @version      2.0.0"));
  });

  it("adds a directive after its neighbour with matching alignment and ending", () => {
    const src = fixtures.CRLF!;
    const dirs: MetadataDirectiveInput[] = [...parseUserscript(src)!.directives];
    const i = dirs.findIndex((d) => d.key === "grant" && d.value === "GM_setValue");
    dirs.splice(i + 1, 0, { key: "grant", value: "GM_xmlhttpRequest", raw: "" });
    const out = updateMetadata(src, dirs);
    expect(out).toBe(
      src.replace("// @grant        GM_setValue\r\n", "// @grant        GM_setValue\r\n// @grant        GM_xmlhttpRequest\r\n"),
    );
  });

  it("appends and removes directives, keeping other lines in place", () => {
    const src = fixtures.LF!;
    const dirs: MetadataDirectiveInput[] = parseUserscript(src)!.directives.filter((d) => d.key !== "noframes");
    dirs.push({ key: "run-at", value: "document-idle" });
    const out = updateMetadata(src, dirs);
    expect(out).toContain("// @x-custom     whatever\n// @run-at       document-idle\n//\n// plain comment\n");
    expect(out).not.toContain("@noframes");
    expect(out.endsWith("// ==/UserScript==\nconsole.log(1);\n")).toBe(true);
  });

  it("adds to a block with no directives, before the closing marker", () => {
    const out = updateMetadata(fixtures.empty!, [{ key: "name", value: "N" }, { key: "noframes", value: "" }]);
    expect(out).toBe("// ==UserScript==\n// @name N\n// @noframes\n// ==/UserScript==\n");
  });

  it("formats value-less keys without trailing space and keeps BOM", () => {
    const src = fixtures.BOM!;
    const out = updateMetadata(src, [...parseUserscript(src)!.directives, { key: "noframes", value: "" }]);
    expect(out.startsWith("﻿// ==UserScript==")).toBe(true);
    expect(out).toContain("// @x-custom     whatever\n// @noframes\n//\n");
  });

  it("blockText equals the replaced slice", () => {
    const src = fixtures.CRLF!;
    const m = parseUserscript(src)!;
    expect(blockText(src, m.directives)).toBe(src.slice(m.blockStart, m.blockEnd));
  });
});

describe("removeMetadata", () => {
  it("removes block lines and the ending after the closing line only", () => {
    expect(removeMetadata(fixtures.CRLF!)).toBe("console.log(1);\r\n");
    expect(removeMetadata(fixtures.BOM!)).toBe("﻿code();\n");
    expect(removeMetadata(fixtures.afterComment!)).toBe("// leading\n/* c */\nrest\n");
    expect(removeMetadata(fixtures.noTrailingNewline!)).toBe("");
    expect(removeMetadata(fixtures.mixedEndings!)).toBe("z");
  });
});

describe("createMetadataBlock", () => {
  it("builds the template with the given line ending", () => {
    const b = createMetadataBlock({}, "\r\n");
    expect(b.split("\r\n")).toEqual([
      "// ==UserScript==",
      "// @name",
      "// @namespace",
      "// @version    0.1.0",
      "// @description",
      "// @match",
      "// @grant      none",
      "// ==/UserScript==",
    ]);
    expect(parseUserscript(b)!.directives).toHaveLength(6);
  });
});
