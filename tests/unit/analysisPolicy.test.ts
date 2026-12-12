import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";
import { AnalysisSession } from "../../src/services/diagnostics/analyze";
import {
  applyPolicy,
  modeLabel,
  parseFileDirective,
  resolvePolicy,
  scriptLanguageOf,
  type ProjectAnalysisDefault,
} from "../../src/services/diagnostics/AnalysisPolicy";
import type { Diagnostic } from "../../src/types/diagnostics";
import type { VirtualFile } from "../../src/types/protocol";

const f = (path: string, content: string): VirtualFile => ({ fileId: path, path, content });

describe("scriptLanguageOf", () => {
  it("is case-insensitive and knows .cjs", () => {
    expect(scriptLanguageOf("a.js")).toBe("javascript");
    expect(scriptLanguageOf("A.JS")).toBe("javascript");
    expect(scriptLanguageOf("a.cjs")).toBe("javascript");
    expect(scriptLanguageOf("a.MJS")).toBe("javascript");
    expect(scriptLanguageOf("a.jsx")).toBe("jsx");
    expect(scriptLanguageOf("a.Ts")).toBe("typescript");
    expect(scriptLanguageOf("a.tsx")).toBe("tsx");
    expect(scriptLanguageOf("a.json")).toBeNull();
    expect(scriptLanguageOf("a.html")).toBeNull();
    expect(scriptLanguageOf("noext")).toBeNull();
  });
});

describe("parseFileDirective", () => {
  const cases: [string, string, "check" | "nocheck" | null][] = [
    ["plain check", "// @ts-check\nlet a;", "check"],
    ["plain nocheck", "// @ts-nocheck\nlet a;", "nocheck"],
    ["triple slash", "/// @ts-check\nlet a;", "check"],
    ["no space", "//@ts-check\nlet a;", "check"],
    ["after a block comment", "/* header */\n// @ts-check\nlet a;", "check"],
    ["after BOM", "﻿// @ts-check\nlet a;", "check"],
    ["after shebang", "#!/usr/bin/env node\n// @ts-nocheck\nlet a;", "nocheck"],
    ["last directive wins", "// @ts-nocheck\n// @ts-check\nlet a;", "check"],
    ["ignored after code", "let a;\n// @ts-check\n", null],
    ["suffix is not a directive", "// @ts-checkfoo\nlet a;", null],
    ["block comment is not a directive", "/* @ts-check */\nlet a;", null],
    ["none", "let a;", null],
  ];
  for (const [name, text, expected] of cases) {
    it(`${name} -> ${expected}`, () => expect(parseFileDirective(text)).toBe(expected));
  }

  it("agrees with TypeScript's own reading of the same text", () => {
    for (const [, text, expected] of cases) {
      const sf = ts.createSourceFile("x.js", text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
      const internal = (sf as unknown as { checkJsDirective?: { enabled: boolean } }).checkJsDirective;
      const tsSays = internal === undefined ? null : internal.enabled ? "check" : "nocheck";
      expect(tsSays, text).toBe(expected);
    }
  });
});

describe("resolvePolicy precedence", () => {
  it("TS files are always typescript, whatever the project default", () => {
    for (const d of ["javascript", "javascript-checked"] as const) {
      expect(resolvePolicy("a.ts", "", d)?.mode).toBe("typescript");
      expect(resolvePolicy("a.TSX", "", d)?.mode).toBe("typescript");
      expect(resolvePolicy("a.ts", "// @ts-check", d)?.mode).toBe("typescript");
    }
  });
  it("JS: directive beats the project default", () => {
    expect(resolvePolicy("a.js", "", "javascript")?.mode).toBe("javascript");
    expect(resolvePolicy("a.js", "", "javascript-checked")?.mode).toBe("javascript-checked");
    expect(resolvePolicy("a.js", "// @ts-check", "javascript")?.mode).toBe("javascript-checked");
    expect(resolvePolicy("a.js", "// @ts-nocheck", "javascript-checked")).toMatchObject({ semantic: false });
    expect(resolvePolicy("a.cjs", "", "javascript")?.language).toBe("javascript");
    expect(resolvePolicy("a.json", "", "javascript")).toBeNull();
  });
  it("labels", () => {
    expect(modeLabel(resolvePolicy("a.js", "", "javascript")!)).toBe("JS");
    expect(modeLabel(resolvePolicy("a.js", "// @ts-check", "javascript")!)).toBe("JS · checked");
    expect(modeLabel(resolvePolicy("a.js", "// @ts-nocheck", "javascript")!)).toBe("JS · no check");
    expect(modeLabel(resolvePolicy("a.ts", "", "javascript")!)).toBe("TS");
  });
});

describe("applyPolicy", () => {
  const js = resolvePolicy("a.js", "", "javascript")!;
  const checked = resolvePolicy("a.js", "// @ts-check", "javascript")!;
  const typed = resolvePolicy("a.ts", "", "javascript")!;
  const sem = (code: number, relativeSpecifier?: boolean) => ({ code, source: "semantic" as const, category: "error" as const, ...(relativeSpecifier === undefined ? {} : { relativeSpecifier }) });
  it("drops the annotation family only in JavaScript mode", () => {
    for (const code of [7005, 7006, 7008, 7019, 7031, 7034, 18046, 2683]) {
      expect(applyPolicy(js, sem(code)), String(code)).toBeNull();
      expect(applyPolicy(checked, sem(code)), String(code)).toBe("error");
      expect(applyPolicy(typed, sem(code)), String(code)).toBe("error");
    }
  });
  it("downgrades the null family and TS2339 to warnings only in JavaScript mode", () => {
    for (const code of [18047, 18048, 18049, 2531, 2532, 2533, 2722, 2339]) {
      expect(applyPolicy(js, sem(code))).toBe("warning");
      expect(applyPolicy(checked, sem(code))).toBe("error");
      expect(applyPolicy(typed, sem(code))).toBe("error");
    }
  });
  it("downgrades the comparison/nullish-operand family to warnings only in JavaScript mode", () => {
    for (const code of [2367, 2678, 2871, 2869]) {
      expect(applyPolicy(js, sem(code)), String(code)).toBe("warning");
      expect(applyPolicy(checked, sem(code)), String(code)).toBe("error");
      expect(applyPolicy(typed, sem(code)), String(code)).toBe("error");
    }
  });
  it("keeps the real mistakes in every mode", () => {
    for (const code of [2304, 2322]) {
      for (const p of [js, checked, typed]) expect(applyPolicy(p, sem(code))).toBe("error");
    }
  });
  it("environment rules apply everywhere; parser and heuristics are never filtered", () => {
    for (const p of [js, checked, typed]) {
      expect(applyPolicy(p, sem(7026))).toBeNull();
      expect(applyPolicy(p, sem(2307, false))).toBe("information");
      expect(applyPolicy(p, sem(2307, true))).toBe("error");
      expect(applyPolicy(p, { code: 7006, source: "parser", category: "error" })).toBe("error");
      expect(applyPolicy(p, { code: 6133, source: "heuristic", category: "warning" })).toBe("warning");
    }
  });
});

describe("AnalysisSession through the policy (real ES2022 + DOM libs)", () => {
  let session: AnalysisSession;
  beforeAll(() => {
    session = new AnalysisSession();
  });
  const run = async (files: VirtualFile[], mode?: ProjectAnalysisDefault): Promise<Diagnostic[]> => {
    session.setFiles(files, mode);
    return (await session.analyze(files.map((x) => x.fileId))).diagnostics;
  };
  const codes = (d: Diagnostic[], fileId?: string) => d.filter((x) => fileId === undefined || x.fileId === fileId).map((x) => x.code);

  const UNANNOTATED = [
    "export function add(a, b) { return a + b; }",
    "export function sum(...xs) { return xs.length; }",
    "try { add(1, 2); } catch (e) { console.log(e.message); }",
    "export function who() { return this.name; }",
  ].join("\n");

  it("JS mode: no 7006/7019/18046/2683", async () => {
    const c = codes(await run([f("a.js", UNANNOTATED)]));
    for (const code of ["TS7006", "TS7019", "TS18046", "TS2683"]) expect(c).not.toContain(code);
  }, 60_000);

  it("@ts-check restores them for that file only", async () => {
    const d = await run([f("a.js", `// @ts-check\n${UNANNOTATED}`), f("b.js", UNANNOTATED)]);
    for (const code of ["TS7006", "TS7019", "TS18046", "TS2683"]) {
      expect(codes(d, "a.js")).toContain(code);
      expect(codes(d, "b.js")).not.toContain(code);
    }
  }, 60_000);

  it("project default 'javascript-checked' restores them for every JS file", async () => {
    const d = await run([f("a.js", UNANNOTATED), f("b.jsx", UNANNOTATED)], "javascript-checked");
    for (const id of ["a.js", "b.jsx"]) for (const code of ["TS7006", "TS7019", "TS18046", "TS2683"]) expect(codes(d, id)).toContain(code);
  }, 60_000);

  it("TS keeps 7006/7019/18046/2683 in every project mode", async () => {
    for (const mode of ["javascript", "javascript-checked"] as const) {
      const d = await run([f("a.ts", UNANNOTATED)], mode);
      for (const code of ["TS7006", "TS7019", "TS18046", "TS2683"]) expect(codes(d, "a.ts"), `${mode} ${code}`).toContain(code);
    }
  }, 60_000);

  it("JS keeps real mistakes: 2304, relative 2307, 2367, 2678, 2871, 2869", async () => {
    const d = await run([
      f(
        "a.js",
        [
          'import { z } from "./nope.js";', // 2307
          "export const v = missing + 1;", // 2304
          "export const c = 'a' === 1;", // 2367
          "export const n = null ?? 1;", // 2871
          "export const o = (1 ? 2 : 3) ?? 4;", // 2869
          "switch ('x') { case 1: break; }", // 2678
          "console.log(z);",
        ].join("\n"),
      ),
    ]);
    const c = codes(d, "a.js");
    for (const code of ["TS2307", "TS2304", "TS2367", "TS2871", "TS2869", "TS2678"]) expect(c, code).toContain(code);
    expect(d.filter((x) => x.code === "TS2307")[0]?.category).toBe("error");
  }, 60_000);

  const NEVER_SRC = [
    "const state = { items: [] };",
    "state.items.push({ name: 'a' });", // TS2345 against 'never'
    "const first = state.items[0];",
    "console.log(first.name);", // TS2339 on 'never'
    "function add(list = []) { list.push({ n: 1 }); }", // TS2345 against 'never'
    "const ok = ['a'];",
    "ok.push(5);", // TS2345 against 'string': a real mistake
    "console.log(add, ok);",
  ].join("\n");

  it("JS: arguments/properties against an inferred 'never' are not reported; 'string' mismatches still are", async () => {
    const d = await run([f("a.js", NEVER_SRC)]);
    const msgs = d.filter((x) => x.source === "semantic").map((x) => x.message);
    expect(msgs.filter((m) => m.includes("'never'"))).toEqual([]);
    expect(msgs.some((m) => m.includes("parameter of type 'string'"))).toBe(true);
  }, 60_000);

  it("the 'never' artifacts come back under @ts-check, JS + type checking and TS", async () => {
    for (const [path, content, mode] of [
      ["a.js", `// @ts-check\n${NEVER_SRC}`, "javascript"],
      ["a.js", NEVER_SRC, "javascript-checked"],
      ["a.ts", NEVER_SRC, "javascript"],
    ] as const) {
      const d = await run([f(path, content)], mode);
      expect(d.some((x) => x.code === "TS2345" && x.message.includes("'never'")), `${path} ${mode}`).toBe(true);
    }
  }, 60_000);

  it("JS: DOM null lookups and unknown properties are warnings; errors under @ts-check and in TS", async () => {
    const src = "document.getElementById('x').value = 3;\nconst o = {};\nconsole.log(o.b);\n";
    const js = await run([f("a.js", src)]);
    const hits = js.filter((x) => ["TS18047", "TS2339"].includes(x.code ?? ""));
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits.every((x) => x.category === "warning")).toBe(true);
    const checked = await run([f("a.js", `// @ts-check\n${src}`)]);
    expect(checked.filter((x) => ["TS18047", "TS2339"].includes(x.code ?? "")).every((x) => x.category === "error")).toBe(true);
    const tsd = await run([f("a.ts", src)]);
    expect(tsd.filter((x) => ["TS18047", "TS2339"].includes(x.code ?? "")).every((x) => x.category === "error")).toBe(true);
  }, 60_000);

  it("@ts-nocheck drops semantic diagnostics for that file only, keeps parser errors, in JS and TS", async () => {
    const d = await run([
      f("a.js", "// @ts-nocheck\nconst x = missing;\nconst y = ;\n"),
      f("a.ts", "// @ts-nocheck\nconst x: number = 's';\nconst y = ;\n"),
      f("b.js", "const x = missing;\n"),
    ]);
    for (const id of ["a.js", "a.ts"]) {
      expect(d.filter((x) => x.fileId === id && x.source === "semantic")).toEqual([]);
      expect(d.filter((x) => x.fileId === id && x.source === "parser")).toHaveLength(1);
    }
    expect(codes(d, "b.js")).toContain("TS2304");
  }, 60_000);

  it("@ts-nocheck after code is ignored", async () => {
    const d = await run([f("a.js", "let a = 1;\n// @ts-nocheck\nconst x = missing;\n")]);
    expect(codes(d)).toContain("TS2304");
  }, 60_000);

  it(".jsx follows JS and .tsx follows TS", async () => {
    const src = "export const C = (props) => <div>{props.x}</div>;\n";
    const d = await run([f("a.jsx", src), f("a.tsx", src)]);
    expect(codes(d, "a.jsx")).not.toContain("TS7006");
    expect(codes(d, "a.tsx")).toContain("TS7006");
  }, 60_000);

  it(".cjs and upper-case extensions are analyzed", async () => {
    const d = await run([f("a.cjs", "const x = missing;\n"), f("UPPER.JS", "const y = missing2;\n"), f("Mixed.Ts", "const z: number = 's';\n")]);
    expect(codes(d, "a.cjs")).toContain("TS2304");
    expect(codes(d, "UPPER.JS")).toContain("TS2304");
    expect(codes(d, "Mixed.Ts")).toContain("TS2322");
  }, 60_000);

  it("mixed project: JS imports TS and TS imports JS", async () => {
    const d = await run([
      f("main.js", 'import { t } from "./t.ts";\nexport const a = t + 1;\nexport function pj(p) { return p; }\n'),
      f("t.ts", 'import { a } from "./main.js";\nexport const t: number = 1;\nexport function pt(p) { return a + p; }\n'),
    ]);
    expect(codes(d, "main.js")).not.toContain("TS7006");
    expect(codes(d, "t.ts")).toContain("TS7006");
    expect(codes(d).filter((c) => c === "TS2307")).toEqual([]);
  }, 60_000);

  it("TS diagnostics are identical in every project mode", async () => {
    const corpus = [
      f("a.ts", `${UNANNOTATED}\nconst n: number = 's';\nconst e = missing;\ndocument.getElementById('x').value = 1;\nconst o = {}; o.b;\n`),
      f("c.tsx", "export const C = (p) => <div>{p.x}</div>;\n"),
    ];
    const strip = (d: Diagnostic[]) => d.filter((x) => x.fileId.endsWith("ts") || x.fileId.endsWith("tsx")).map((x) => [x.fileId, x.code, x.category, x.startOffset, x.message]);
    const a = strip(await run(corpus, "javascript"));
    const b = strip(await run(corpus, "javascript-checked"));
    expect(a.length).toBeGreaterThan(5);
    expect(a).toEqual(b);
  }, 60_000);

  it("a mode change re-filters without changing the program", async () => {
    const files = [f("a.js", UNANNOTATED)];
    const before = codes(await run(files, "javascript"));
    const after = codes(await run(files, "javascript-checked"));
    expect(before).not.toContain("TS7006");
    expect(after).toContain("TS7006");
  }, 60_000);

  it("never reports the JSX intrinsic-elements artifact", async () => {
    const d = await run([f("a.tsx", "export const el = <div>hi</div>;\n"), f("a.jsx", "export const el = <div>hi</div>;\n")], "javascript-checked");
    expect(codes(d)).not.toContain("TS7026");
  }, 60_000);
});
