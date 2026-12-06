/* P5-01 spike: cost of a 10k-step trace in Chromium with CPU throttling (stand-in for a mid-range phone).
 * Input: /tmp/spike/workloads.json written by the generator test (instrumented + plain code, sites, serializer JS).
 * Run: node scripts/spikes/p5-01-cost.cjs  (needs the preinstalled Playwright Chromium) */
const { chromium } = require("playwright");
const fs = require("fs");
const w = JSON.parse(fs.readFileSync("/tmp/spike/workloads.json", "utf8"));

const workerSrc = `
${w.serializer.replace(/^export /gm, "")}
const CAP = 10000;
const SHALLOW = { maxDepth: 2, maxItems: 20, maxStringLength: 200, maxNodes: 100 };
const TIGHT = { maxDepth: 1, maxItems: 8, maxStringLength: 80, maxNodes: 24 };
self.onmessage = (e) => {
  const { code, sites, mode } = e.data;
  const frames = [];
  const stack = [];
  const U = Symbol();
  let halted = false;
  const SENT = new Error("cap");
  const lim = mode === "locals-default" ? undefined : mode === "locals-tight" ? TIGHT : SHALLOW;
  const rec = (kind, id, thunk) => {
    if (frames.length >= CAP) { halted = true; throw SENT; }
    let locals;
    if (thunk && mode.startsWith("locals")) {
      const vals = thunk(); const names = sites[id].names; locals = {};
      for (let i = 0; i < vals.length; i++) locals[names[i]] = vals[i] === U ? "U" : serializeValue(vals[i], lim);
    }
    frames.push({ kind, id, depth: stack.length, locals });
  };
  const rt = {
    U, T(f) { try { return f(); } catch { return U; } },
    step(id, a, thunk) { if (halted) throw SENT; rec("s", id, thunk); },
    enter(id, thunk) { if (halted) throw SENT; const a = { id }; stack.push(a); rec("e", id, thunk); return a; },
    exit(a) { stack.pop(); if (frames.length < CAP) rec("x", a.id); },
    ret(a, v) { return v; }, suspend(a, v) { return v; }, resume(a, v) { return v; },
    rethrow(err) { if (err === SENT) throw err; },
  };
  globalThis.__jspro = rt;
  const t0 = performance.now();
  try { new Function(code)(); } catch (err) { if (err !== SENT) throw err; }
  const run = performance.now() - t0;
  const t1 = performance.now();
  const json = JSON.stringify(frames);
  const stringify = performance.now() - t1;
  const t2 = performance.now();
  structuredClone(frames);
  const clone = performance.now() - t2;
  postMessage({ mode, frames: frames.length, runMs: Math.round(run * 10) / 10, jsonKB: Math.round(json.length / 1024), stringifyMs: Math.round(stringify), cloneMs: Math.round(clone) });
};
`;

(async () => {
  const browser = await chromium.launch();
  const results = [];
  for (const rate of [1, 4, 6]) {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto("about:blank");
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    for (const name of ["A", "B", "C"]) {
      for (const mode of ["plain", "step-only", "locals-tight", "locals-shallow", "locals-default"]) {
        const code = mode === "plain" ? w[name].plain : w[name].inst;
        // CDP CPU throttling only slows the renderer main thread, so the harness runs there (same code as the worker).
        const r = await page.evaluate(
          ({ workerSrc, code, sites, mode }) => {
            const src = workerSrc.replace("self.onmessage = (e) =>", "globalThis.__h = (e) =>").replace("postMessage(", "globalThis.__out = (");
            (0, eval)(src);
            globalThis.__h({ data: { code, sites, mode } });
            return globalThis.__out;
          },
          { workerSrc, code, sites: w[name].sites, mode },
        );
        results.push({ cpu: rate + "x", workload: name, ...r });
      }
    }
    await ctx.close();
  }
  await browser.close();
  console.table(results);
  console.log(JSON.stringify({ sizes: Object.fromEntries(["A", "B", "C"].map((k) => [k, [w[k].plainBytes, w[k].instBytes]])) }));
})();
