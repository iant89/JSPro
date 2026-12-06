import { describe, expect, it } from "vitest";
import { transpileProject } from "../../src/services/diagnostics/transpile";
import { handleRequest } from "../../src/services/diagnostics/compiler.worker";
import { runProgram } from "./helpers/traceMock";

/** Native (uninstrumented) rejection sink for tests that end in a sentinel rejection. */
const swallow = (): undefined => undefined;
const vf = (path: string, content: string) => ({ fileId: path, path, content });

/** Differential check: instrumented and plain runs print the same thing. */
async function same(source: string, fileName = "main.ts") {
  const plain = await runProgram(source, { instrument: false, fileName, limit: 1e6 });
  const traced = await runProgram(source, { instrument: true, fileName, limit: 1e6 });
  expect(plain.error).toBeUndefined();
  expect(traced.error).toBeUndefined();
  expect(traced.logs).toEqual(plain.logs);
  expect(traced.stackDepthAfter).toBe(0);
  return { plain, traced };
}

describe("instrumentation is opt-in", () => {
  it("leaves non-instrumented output byte-identical and returns no sites", () => {
    const files = [vf("a.ts", "export const a: number = 1;\nfunction f() { return a }\nf();\n")];
    const off = transpileProject(files, "a.ts");
    const explicitOff = transpileProject(files, "a.ts", { instrument: false });
    expect(explicitOff.modules).toEqual(off.modules);
    expect(off.sites).toBeUndefined();
    expect(off.modules[0]?.code).not.toContain("__jspro");
  });

  it("the Compiler worker no longer rejects instrument:true and returns the site table", () => {
    const res = handleRequest({ type: "transpile", id: "r" as never, files: [vf("m.ts", "let x = 1;\nx++;")], entryPath: "m.ts", instrument: true });
    expect(res.type).toBe("transpileResult");
    if (res.type !== "transpileResult") return;
    expect(res.sites?.length).toBe(2);
    expect(res.modules[0]?.code).toContain("__jspro.step(");
  });
});

describe("snapshot of emitted code", () => {
  it("statements, functions, returns, catch, async and generators", () => {
    const src = [
      "function add(a: number, b = 2): number {",
      "  const s = a + b;",
      "  if (s > 3) return s;",
      "  try { risky(); } catch { return -1; }",
      "  return s;",
      "}",
      "const dbl = (n: number) => n * 2;",
      "async function load() { const r = await fetchIt(); return r; }",
      "function* gen() { yield 1; }",
      "for (let i = 0; i < 2; i++) add(i);",
      "",
    ].join("\n");
    const { modules, sites } = transpileProject([vf("main.ts", src)], "main.ts", { instrument: true });
    expect(modules[0]?.code).toMatchSnapshot();
    expect(sites).toMatchSnapshot();
  });
});

describe("spike Q1: TSX/JSX and type erasure for all five extensions", () => {
  const typed = (ext: "ts" | "tsx") => `
    interface P { n: number }
    type Id = string;
    enum Color { Red, Green }
    function mk(p: P): Id { return String(p.n) + Color[Color.Green]; }
    const h = (tag: string, props: unknown, ...kids: unknown[]) => ({ tag, kids });
    console.log(mk({ n: 2 } as P));
    ${ext === "tsx" ? 'const el = <div id="x">{mk({ n: 1 })}<b>hi</b></div>; console.log(JSON.stringify(el));' : ""}
  `;
  const plainJs = `
    function mk(p) { return String(p.n); }
    const h = (tag, props, ...kids) => ({ tag, kids });
    console.log(mk({ n: 2 }));
    EXTRA
  `;
  const react = { React: { createElement: (tag: string, _p: unknown, ...kids: unknown[]) => ({ tag, kids }) } };

  it.each([
    ["main.ts", typed("ts")],
    ["main.tsx", typed("tsx")],
    ["main.js", plainJs.replace("EXTRA", "")],
    ["main.mjs", plainJs.replace("EXTRA", "")],
    ["main.jsx", plainJs.replace("EXTRA", 'console.log(JSON.stringify(<div id="x">{mk({ n: 1 })}<b>hi</b></div>));')],
  ])("%s runs the same instrumented and plain, with no types or JSX left", async (fileName, source) => {
    const opts = { fileName, globals: react, limit: 1e6 };
    const plain = await runProgram(source, { ...opts, instrument: false });
    const traced = await runProgram(source, { ...opts, instrument: true });
    expect(plain.error).toBeUndefined();
    expect(traced.error).toBeUndefined();
    expect(traced.logs).toEqual(plain.logs);
    expect(traced.frames.length).toBeGreaterThan(3);
    const { modules, diagnostics } = transpileProject([vf(fileName, source)], fileName, { instrument: true });
    expect(diagnostics).toEqual([]);
    expect(modules[0]?.code).not.toMatch(/interface |: number|<div/);
  });
});

describe("spike Q2: the step cap cannot be swallowed", () => {
  const cases: Record<string, string> = {
    "try { while (true) {} } catch {}": "try { while (true) {} } catch {}",
    "while (true) { try { f() } catch {} }": "function f() {} while (true) { try { f() } catch (e) {} }",
    "catch that inspects the error": "try { for (;;) {} } catch (e) { console.log('swallowed', e) }",
    "destructured catch binding": "try { for (;;) {} } catch ({ message }) { console.log('swallowed', message) }",
    "finally with return": "function g() { try { for (;;) {} } finally { return 1 } } while (true) { g() }",
    "nested functions and catch": "function a() { try { b() } catch {} } function b() { while (true) { try { } catch {} } } a(); a();",
    "do-while with empty body catch in loop": "let i = 0; do { try { i++ } catch {} } while (true)",
    "catch in a method": "class A { m() { try { while (true); } catch (e) {} } } new A().m(); console.log('after')",
  };
  it.each(Object.entries(cases))("halts: %s", async (_name, src) => {
    const out = await runProgram(src, { instrument: true, limit: 200 });
    expect(out.halted).toBe(true);
    expect(out.error).toBe(out.sentinel);
    expect(out.logs.filter((l) => l.startsWith("swallowed") || l === "after")).toEqual([]);
    expect(out.frames.length).toBe(200);
  });

  it("an async function with try/catch around an await loop halts too", async () => {
    const src = "async function main() { try { while (true) { await null; } } catch {} } main().then(() => console.log('done')).catch(swallow);";
    const out = await runProgram(src, { instrument: true, limit: 200, globals: { swallow } });
    expect(out.halted).toBe(true);
    expect(out.logs).not.toContain("done");
  });

  it("after the halt a promise .catch handler cannot run user code either", async () => {
    const src = "async function f() { while (true) { await null } }\nf().catch(() => console.log('caught-by-promise')).catch(swallow);";
    const out = await runProgram(src, { instrument: true, limit: 50, globals: { swallow } });
    expect(out.halted).toBe(true);
    // The handler's own first step throws the sentinel again, so the log never happens. The
    // runtime must still end the trace at the halt and ignore sentinel rejections.
    expect(out.logs).toEqual([]);
  });
});

describe("spike Q4: async and generators", () => {
  it("depth is balanced and frames come out in real execution order", async () => {
    const src = `
      const order: string[] = [];
      async function inner(n: number) { order.push("inner" + n); await null; order.push("inner-resumed" + n); return n; }
      async function outer() { const a = await inner(1); const b = await inner(2); return a + b; }
      function* gen() { const x = yield 1; yield x + 1; }
      async function main() {
        const p = outer();
        const g = gen(); g.next(); g.next(5);
        const v = await p;
        console.log(v, order.join(","));
      }
      main();
    `;
    const { traced } = await same(src);
    for (const fr of traced.frames) expect(fr.depth).toBeGreaterThanOrEqual(0);
    const enters = traced.frames.filter((f) => f.kind === "function-enter").length;
    const exits = traced.frames.filter((f) => f.kind === "function-exit").length;
    // `gen` is left suspended, so it has an enter and no exit; the stack is still balanced (checked by `same`).
    expect(enters - exits).toBe(1);
    const callStacks = traced.frames.filter((f) => f.kind === "statement").map((f) => f.stack.join(">"));
    // outer awaits inner(1): while outer is suspended, main's later statements run with only main on the stack.
    expect(callStacks).toContain("main>outer>inner");
    expect(callStacks.some((s) => s === "main")).toBe(true);
  });

  it("an interleaved timer callback is not recorded as running inside a suspended function", async () => {
    const src = `
      async function slow() { await new Promise((r) => setTimeout(r, 1)); console.log("slow-resumed"); }
      function other() { console.log("other"); }
      slow(); setTimeout(other, 0);
    `;
    const { traced } = await same(src);
    const otherFrames = traced.frames.filter((f) => f.kind === "statement" && f.stack.at(-1) === "other");
    expect(otherFrames.length).toBeGreaterThan(0);
    for (const f of otherFrames) expect(f.stack).toEqual(["other"]);
  });

  it("a generator abandoned mid-way and one closed with return() leave the stack balanced", async () => {
    const src = `
      function* g() { try { yield 1; yield 2; } finally { console.log("cleanup"); } }
      const a = g(); a.next();
      const b = g(); b.next(); b.return(9);
      console.log("ok");
    `;
    await same(src);
  });

  it("a rejected await resumes the activation so later steps keep the right stack", async () => {
    const src = [
      "async function bad() { throw new Error('x'); }",
      "async function main() {",
      "  try { await bad(); } catch (e) {",
      "    console.log('caught');",
      "  }",
      "  console.log('after');",
      "}",
      "main();",
    ].join("\n");
    const { traced } = await same(src);
    for (const line of [4, 6]) {
      const f = traced.frames.find((fr) => fr.kind === "statement" && fr.line === line);
      expect(f?.stack.join(">")).toBe("main");
    }
  });

  it("yield* delegation stays balanced", async () => {
    await same(`
      function* inner() { yield 1; yield 2; }
      function* outer() { yield* inner(); yield 3; }
      console.log([...outer()].join(","));
    `);
  });
});

describe("semantics preserved (differential)", () => {
  const programs: Record<string, string> = {
    "closures and loops": `const fs: Array<() => number> = []; for (let i = 0; i < 3; i++) fs.push(() => i); console.log(fs.map((f) => f()).join());`,
    "labels": `outer: for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) { if (j === 1) continue outer; if (i === 2) break outer; console.log(i, j); } }`,
    "switch with lexicals": `function f(v: number) { switch (v) { case 1: { let a = 1; return a; } default: return 0; } } console.log(f(1), f(2));`,
    "arguments and this in arrows": `function f(this: any) { const g = () => [this.k, arguments.length]; return g(); } console.log(f.call({ k: 7 }, 1, 2));`,
    "getters, setters, statics, class fields": `class A { static s = 1; #p = 2; f = 3; get p() { return this.#p; } set p(v) { this.#p = v; } static { A.s++; } } const a = new A(); a.p = 9; console.log(A.s, a.p, a.f);`,
    "derived ctor with parameter properties": `class B { constructor(public z: number) {} } class D extends B { constructor(public q: number) { super(q + 1); } } const d = new D(1); console.log(d.q, d.z);`,
    "derived ctor with field initialisers": `class B { x = 1 } class D extends B { y = this.x + 1; constructor() { super(); } } console.log(new D().y);`,
    "use strict directive stays first": `function f() { "use strict"; return (function () { return this === undefined; })(); } console.log(f());`,
    "destructuring catch": `try { throw { message: "m" }; } catch ({ message }) { console.log(message); }`,
    "TDZ reads never throw from the hooks": `function f() { return later; } let later = 1; console.log(f());`,
    "if/else-if chains without blocks": `function c(n: number) { if (n < 0) return "neg"; else if (n === 0) return "zero"; else return "pos"; } console.log(c(-1), c(0), c(1));`,
    "generators, spread, default params": `function* g(a = 1, ...r: number[]) { yield a; yield* r; } console.log([...g(undefined, 2, 3)].join());`,
    "tagged templates and optional chaining": "const t = (s: TemplateStringsArray, ...v: number[]) => s.raw.join('|') + v.join(); const o: any = { a: { b: 1 } }; console.log(t`x${1}y`, o?.a?.b, o.c?.d);",
    "var hoisting and function declarations in blocks": `console.log(typeof h); { function h() {} } var v1 = 1; if (true) { var v2 = 2; } console.log(v1 + v2);`,
    "finally ordering": `function f() { try { return "t"; } finally { console.log("fin"); } } console.log(f());`,
  };
  it.each(Object.entries(programs))("%s", async (_n, src) => {
    await same(src);
  });
});

describe("locals and TDZ", () => {
  it("records locals by name, marks not-yet-initialised lexicals unavailable and never throws", async () => {
    const src = ["function f(p: number) {", "  const early = p + 1;", "  let late = early * 2;", "  return late;", "}", "f(1);"].join("\n");
    const out = await runProgram(src, { instrument: true });
    expect(out.error).toBeUndefined();
    const stmts = out.frames.filter((f) => f.kind === "statement" && f.stack.at(-1) === "f");
    const first = stmts[0];
    expect(first?.line).toBe(2);
    expect(first?.unavailable).toEqual(["early", "late"]);
    expect(first?.locals).toMatchObject({ p: 1 });
    const third = stmts[2];
    expect(third?.line).toBe(4);
    expect(third?.locals).toMatchObject({ p: 1, early: 2, late: 4 });
    const exit = out.frames.find((f) => f.kind === "function-exit");
    expect(exit?.returnValue).toBe(4);
  });

  it("reads imports defensively and leaves out imports used only as types", () => {
    const files = [
      vf("m.ts", 'import { T, v } from "./t";\nimport { Response } from "./t";\nconst x: T = v;\nconst r: Response | null = null;\nconsole.log(x, r, { v });'),
      vf("t.ts", "export type T = number;\nexport interface Response { ok: boolean }\nexport const v = 1;"),
    ];
    const { modules, sites } = transpileProject(files, "m.ts", { instrument: true });
    const main = modules.find((m) => m.path === "m.ts");
    expect(main?.code).toContain("__jspro.T(() => v)");
    // A type-only import must not be listed: reading it would show a same-named global (Response) instead.
    expect(main?.code).not.toContain("() => T)");
    expect(main?.code).not.toContain("() => Response)");
    expect(sites?.filter((s) => s.path === "m.ts").every((s) => !s.names.includes("Response") && !s.names.includes("T"))).toBe(true);
  });

  it("caps the locals listed per site", () => {
    const names = Array.from({ length: 50 }, (_, i) => `v${i}`);
    const { sites } = transpileProject([vf("m.ts", `const ${names.map((n) => `${n} = 1`).join(", ")};\nconsole.log(1);`)], "m.ts", { instrument: true, maxLocals: 10 });
    expect(sites?.every((s) => s.names.length <= 10)).toBe(true);
  });
});

describe("positions are original-source line/column", () => {
  it("is CRLF-safe and 1-based", () => {
    const src = "const a = 1;\r\n  console.log(a);\r\n\r\nfunction f() {\r\n  return 2;\r\n}\r\n";
    const { sites } = transpileProject([vf("m.ts", src)], "m.ts", { instrument: true });
    const stmt = sites?.filter((s) => s.kind === "statement") ?? [];
    expect(stmt.map((s) => [s.line, s.column, s.endLine])).toEqual([
      [1, 1, 1],
      [2, 3, 2],
      [5, 3, 5],
    ]);
    const fn = sites?.find((s) => s.kind === "function");
    expect([fn?.line, fn?.column, fn?.endLine, fn?.functionName]).toEqual([4, 1, 6, "f"]);
  });

  it("names methods, arrows and anonymous functions", () => {
    const src = "class K { m() {} get g() { return 1 } constructor() {} }\nconst arrow = () => 1;\nconst o = { meth() {} , fn: function () {} };\nsetTimeout(() => 1);";
    const { sites } = transpileProject([vf("m.ts", src)], "m.ts", { instrument: true });
    expect(sites?.filter((s) => s.kind === "function").map((s) => s.functionName)).toEqual(["K.m", "K.get g", "K.constructor", "arrow", "meth", "fn", "<anonymous>"]);
  });
});
