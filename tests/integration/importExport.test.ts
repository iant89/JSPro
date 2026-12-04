import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { buildProjectZip, exportFileBlob, fileBytes } from "../../src/services/export/ProjectExporter";
import { decodeSource, encodeSource, NotUtf8Error } from "../../src/services/export/sourceCodec";
import { importFiles } from "../../src/services/import/ImportService";
import { makeServices } from "./helpers";

const bytes = (s: string) => new TextEncoder().encode(s);
const arr = (b: ArrayLike<number> | false | undefined) => Array.from(b || []);
const blobBytes = async (b: Blob) => arr(new Uint8Array(await b.arrayBuffer()));

/** Nasty-but-valid sources: BOM, CRLF/CR/LF mixed, no trailing newline, emoji, trailing spaces, tabs, empty. */
const SAMPLES: Record<string, Uint8Array> = {
  "bom.js": new Uint8Array([0xef, 0xbb, 0xbf, ...bytes("console.log('x');\r\n")]),
  "crlf.ts": bytes("const a = 1;\r\nconst b = 2;\r\n"),
  "mixed.css": bytes("a {\r\n\tcolor: red;  \n}\rb{}\n\n\n"),
  "no-newline.json": bytes('{"é":"日本語 😀"}'),
  "empty.js": new Uint8Array(),
  "ugly.mjs": bytes("function   f ( ){return   1}   ;;\n\n\n   \t \n"),
};

describe("source codec", () => {
  it("round-trips a BOM, every line ending and astral characters byte for byte", () => {
    for (const b of Object.values(SAMPLES)) expect(arr(encodeSource(decodeSource(b)))).toEqual(arr(b));
    expect(decodeSource(SAMPLES["bom.js"]!).charCodeAt(0)).toBe(0xfeff);
  });
  it("refuses bytes that are not UTF-8 instead of altering them", () => {
    expect(() => decodeSource(new Uint8Array([0x61, 0xff, 0xfe, 0x62]))).toThrow(NotUtf8Error);
    expect(() => decodeSource(new Uint8Array([0xff, 0xfe, 0x61, 0x00]))).toThrow(NotUtf8Error); // UTF-16 LE
  });
});

describe("import then export", () => {
  it("stores imported text exactly and exports the identical bytes", async () => {
    const { files, projects } = makeServices();
    const p = await projects.create("P");
    await projects.open(p.id);
    const result = await importFiles(files, p.id, Object.entries(SAMPLES).map(([name, b]) => ({ name, bytes: b })));
    expect(result.skipped).toEqual([]);
    expect(result.imported).toHaveLength(Object.keys(SAMPLES).length);
    for (const [name, original] of Object.entries(SAMPLES)) {
      const node = files.findByPath(p.id, name);
      expect(node?.kind).toBe("file");
      if (node?.kind !== "file") continue;
      expect(arr(fileBytes(node.content))).toEqual(arr(original));
      expect(await blobBytes(exportFileBlob(name, node.content))).toEqual(arr(original));
    }
  });

  it("survives a reload from IndexedDB", async () => {
    const s = makeServices();
    const p = await s.projects.create("P");
    await s.projects.open(p.id);
    await importFiles(s.files, p.id, [{ name: "bom.js", bytes: SAMPLES["bom.js"]! }]);
    const again = s.reopen();
    await again.files.loadProject(p.id);
    const node = again.files.findByPath(p.id, "bom.js");
    expect(arr(node?.kind === "file" && fileBytes(node.content))).toEqual(arr(SAMPLES["bom.js"]));
  });

  it("skips unsupported, non-UTF-8 and badly named files and imports the rest", async () => {
    const { files, projects } = makeServices();
    const p = await projects.create("P");
    await projects.open(p.id);
    const result = await importFiles(files, p.id, [
      { name: "ok.js", bytes: bytes("1") },
      { name: "pic.png", bytes: bytes("x") },
      { name: "latin1.js", bytes: new Uint8Array([0x63, 0xe9]) },
    ]);
    expect(result.imported.map((f) => f.name)).toEqual(["ok.js"]);
    expect(result.skipped.map((s) => s.name)).toEqual(["pic.png", "latin1.js"]);
    expect(files.findByPath(p.id, "latin1.js")).toBeUndefined();
  });

  it("never overwrites: name clashes (any case, and within one batch) get a numeric suffix", async () => {
    const { files, projects } = makeServices();
    const p = await projects.create("P");
    await projects.open(p.id);
    await files.createFile(p.id, null, "a.js", "original");
    const result = await importFiles(files, p.id, [
      { name: "A.JS", bytes: bytes("new1") },
      { name: "a.js", bytes: bytes("new2") },
    ]);
    expect(result.imported.map((f) => f.name)).toEqual(["A (2).JS", "a (3).js"]);
    const a = files.findByPath(p.id, "a.js");
    expect(a?.kind === "file" && a.content).toBe("original");
  });
});

describe("project ZIP export", () => {
  it("contains every file at its path with the exact stored bytes, plus empty folders", async () => {
    const { files, projects } = makeServices();
    const p = await projects.create("P");
    await projects.open(p.id);
    await importFiles(files, p.id, Object.entries(SAMPLES).map(([name, b]) => ({ name, bytes: b })));
    await files.createFromPaths(p.id, [{ path: "src/util/deep.ts", content: "export {};\r\n" }]);
    await files.createFolder(p.id, null, "empty-dir");
    const zip = await JSZip.loadAsync(await buildProjectZip(files.nodesOf(p.id)));
    for (const [name, original] of Object.entries(SAMPLES)) {
      expect(arr(await zip.file(name)!.async("uint8array"))).toEqual(arr(original));
    }
    expect(await zip.file("src/util/deep.ts")!.async("string")).toBe("export {};\r\n");
    expect(zip.files["empty-dir/"]?.dir).toBe(true);
    expect(zip.files["src/"]?.dir).toBe(true);
  });
});
