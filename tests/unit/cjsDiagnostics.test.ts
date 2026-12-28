import { describe, expect, it } from "vitest";
import { AnalysisSession } from "../../src/services/diagnostics/analyze";
import type { VirtualFile } from "../../src/types/protocol";

const f = (path: string, content: string): VirtualFile => ({ fileId: path, path, content });
const codes = async (files: VirtualFile[], id: string) => {
  const s = new AnalysisSession(async () => "interface Array<T> { length: number }\n");
  s.setFiles(files);
  return (await s.analyze([id])).diagnostics.map((d) => d.code);
};

describe("diagnostics for .cjs files", () => {
  it("does not report the CommonJS globals or a require() of a sibling .cjs", async () => {
    const found = await codes(
      [
        f("main.cjs", "const a = require('./x');\nconst b = require('./lib');\nvoid [__dirname, __filename, a, b];\nmodule.exports = a;\n"),
        f("x.cjs", "module.exports = 1;"),
        f("lib/index.cjs", "module.exports = 2;"),
      ],
      "main.cjs",
    );
    expect(found).toEqual([]);
  });

  it("still reports a require() of a missing file, and other undefined names", async () => {
    const found = await codes([f("main.cjs", "require('./nope');\nundefinedThing();\n")], "main.cjs");
    expect(found).toEqual(expect.arrayContaining(["TS2307", "TS2304"]));
  });

  it("does not hide CommonJS names in plain .js files", async () => {
    const found = await codes([f("a.js", "console.log(__dirname);\n")], "a.js");
    expect(found.length).toBeGreaterThan(0);
  });
});
