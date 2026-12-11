import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { bootChunks, entryAssets, findTsLeaks, staticImports } from "../../scripts/check-main-thread-ts.mjs";

const HTML = `<script type="module" crossorigin src="/JSPro/assets/index-A.js"></script>
<link rel="modulepreload" crossorigin href="/JSPro/assets/vendor-B.js">
<link rel="stylesheet" href="/JSPro/assets/index-C.css">`;

describe("check-main-thread-ts helpers", () => {
  it("finds module scripts and modulepreload links only", () => {
    expect(entryAssets(HTML).sort()).toEqual(["assets/index-A.js", "assets/vendor-B.js"]);
  });

  it("reads static imports and re-exports but not dynamic imports", () => {
    const code = `import{a as b}from"./vendor-B.js";import"./side-S.js";export{x}from"./re-R.js";const l=()=>import("./lazy-L.js");`;
    expect(staticImports(code).sort()).toEqual(["./re-R.js", "./side-S.js", "./vendor-B.js"]);
  });

  it("walks the static graph and skips lazy chunks", () => {
    const files: Record<string, string> = {
      "assets/index-A.js": `import{a}from"./vendor-B.js";import("./lazy-L.js");`,
      "assets/vendor-B.js": `export const a=1;`,
      "assets/lazy-L.js": `ts.createSourceFile()`,
    };
    const read = (f: string) => files[f] ?? null;
    const chunks = bootChunks(["assets/index-A.js"], read);
    expect(chunks.sort()).toEqual(["assets/index-A.js", "assets/vendor-B.js"]);
    expect(findTsLeaks(chunks, read)).toEqual([]);
  });

  it("reports a leak through a static import", () => {
    const files: Record<string, string> = {
      "assets/index-A.js": `import{a}from"./vendor-B.js";`,
      "assets/vendor-B.js": `var ts={versionMajorMinor:"6.0"};`,
    };
    const read = (f: string) => files[f] ?? null;
    expect(findTsLeaks(bootChunks(["assets/index-A.js"], read), read)).toEqual([
      { file: "assets/vendor-B.js", marker: "versionMajorMinor" },
    ]);
  });
});

describe("check-main-thread-ts CLI", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  function dist(chunk: string): string {
    const d = mkdtempSync(join(tmpdir(), "jspro-dist-"));
    dirs.push(d);
    mkdirSync(join(d, "assets"));
    writeFileSync(join(d, "index.html"), `<script type="module" src="/JSPro/assets/index-A.js"></script>`);
    writeFileSync(join(d, "assets", "index-A.js"), chunk);
    return d;
  }
  const script = "scripts/check-main-thread-ts.mjs";

  it("exits 0 for a clean entry chunk", () => {
    expect(execFileSync("node", [script, dist("console.log(1)")]).toString()).toContain("OK");
  });

  it("exits 1 and names the chunk when the compiler leaks in", () => {
    const r = spawnSync("node", [script, dist("function createSourceFile(){}")]);
    expect(r.status).toBe(1);
    expect(r.stderr.toString()).toContain("index-A.js");
  });
});
