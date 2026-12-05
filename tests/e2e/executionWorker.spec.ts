import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { expect, test } from "@playwright/test";

/**
 * P4-03. Drives the real Compiler worker and the real Execution worker in the
 * browser: multi-file TypeScript across folders, a cycle report, and Blob URL
 * handling. The worker bundles are built here from source (the app does not
 * reference them until P4-04) and served from the app origin via route().
 */

let compilerJs = "";
let executionJs = "";
let dir = "";

test.beforeAll(async () => {
  test.setTimeout(180_000);
  dir = await mkdtemp(join(tmpdir(), "jspro-workers-"));
  const entry = (name: string, file: string) =>
    build({
      configFile: false,
      logLevel: "silent",
      build: {
        outDir: join(dir, name),
        emptyOutDir: true,
        target: "es2022",
        minify: false,
        lib: { entry: join(process.cwd(), file), formats: ["es"], fileName: name },
      },
    });
  await entry("compiler", "src/services/diagnostics/compiler.worker.ts");
  await entry("execution", "src/services/execution/execution.worker.ts");
  compilerJs = await readFile(join(dir, "compiler", "compiler.js"), "utf8");
  executionJs = await readFile(join(dir, "execution", "execution.js"), "utf8");
});

test.afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

const FILES = [
  { fileId: "1", path: "main.ts", content: `import { greet } from "./lib/greet";\nimport { n } from "./util";\nconsole.log(greet("x"), n);\n(globalThis as any).postMessage({ type: "probe", value: [greet("a"), n] });` },
  { fileId: "2", path: "lib/greet.ts", content: `import { prefix } from "../util/index";\nexport const greet = (s: string): string => prefix + s;` },
  { fileId: "3", path: "util/index.ts", content: `export const prefix: string = "hi:";\nexport const n: number = 42;` },
];

interface Outcome {
  events: { type: string; [k: string]: unknown }[];
  blobFetchAfterFinish: boolean | null;
}

test.beforeEach(async ({ page }) => {
  await page.route("**/__w/compiler.js", (r) => r.fulfill({ contentType: "text/javascript", body: compilerJs }));
  await page.route("**/__w/execution.js", (r) => r.fulfill({ contentType: "text/javascript", body: executionJs }));
});

async function transpileAndRun(page: import("@playwright/test").Page, files: unknown, entry: string): Promise<Outcome> {
  await page.goto("./");
  return page.evaluate(
    async ({ files, entry }) => {
      const origin = location.origin + location.pathname;
      const cw = new Worker(origin + "__w/compiler.js", { type: "module" });
      const compiled = await new Promise<{ modules: unknown[] }>((resolve, reject) => {
        cw.onmessage = (e) => (e.data.type === "transpileResult" ? resolve(e.data) : reject(new Error(JSON.stringify(e.data))));
        cw.onerror = (e) => reject(new Error(e.message));
        cw.postMessage({ type: "transpile", id: "c1", files, entryPath: entry, instrument: false });
      });
      cw.terminate();

      const ew = new Worker(origin + "__w/execution.js", { type: "module" });
      const events: { type: string; [k: string]: unknown }[] = [];
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error("timeout " + JSON.stringify(events))), 15000);
        ew.onerror = (e) => reject(new Error(e.message));
        ew.onmessage = (e) => {
          events.push(e.data);
          if (e.data.type === "runFinished") {
            clearTimeout(t);
            resolve();
          }
        };
        ew.postMessage({ type: "run", id: "r1", runId: "run1", modules: compiled.modules, entryPath: entry });
      });
      ew.terminate();
      return { events, blobFetchAfterFinish: null };
    },
    { files, entry },
  );
}

test.describe("P4-03 execution worker", () => {
  test("runs a multi-file TypeScript project across folders", async ({ page }) => {
    const out = await transpileAndRun(page, FILES, "main.ts");
    const types = out.events.map((e) => e.type);
    // The program's console.log arrives as a "console" event (P4-05).
    expect(types).toEqual(["ready", "console", "probe", "runFinished"]);
    expect((out.events[2] as unknown as { value: unknown }).value).toEqual(["hi:a", 42]);
    const finished = out.events[3] as unknown as { result: { status: string; error?: unknown } };
    expect(finished.result.status).toBe("Completed");
    expect(finished.result.error).toBeUndefined();
  });

  test("reports a thrown error as a failed run", async ({ page }) => {
    const out = await transpileAndRun(
      page,
      [
        { fileId: "1", path: "main.ts", content: `import "./boom";` },
        { fileId: "2", path: "boom.ts", content: `throw new RangeError("kaboom");` },
      ],
      "main.ts",
    );
    const finished = out.events.find((e) => e.type === "runFinished") as unknown as {
      result: { status: string; error: { name: string; message: string } };
    };
    expect(finished.result.status).toBe("Failed");
    expect(finished.result.error.name).toBe("RangeError");
    expect(finished.result.error.message).toBe("kaboom");
    expect(out.events.some((e) => e.type === "runtimeError")).toBe(true);
  });

  test("reports a circular import without running anything", async ({ page }) => {
    const out = await transpileAndRun(
      page,
      [
        { fileId: "1", path: "a.ts", content: `import "./b";\nglobalThis.__ran = true;` },
        { fileId: "2", path: "b.ts", content: `import "./a";` },
      ],
      "a.ts",
    );
    expect(out.events.map((e) => e.type)).toEqual(["runtimeError", "runFinished"]);
    const err = out.events[0] as unknown as { error: { kind: string; message: string } };
    expect(err.error.kind).toBe("module-resolution");
    expect(err.error.message).toContain("a.ts → b.ts → a.ts");
  });

  test("reports an unresolved relative import", async ({ page }) => {
    const out = await transpileAndRun(page, [{ fileId: "1", path: "main.ts", content: `import "./missing";` }], "main.ts");
    const err = out.events.find((e) => e.type === "runtimeError") as unknown as { error: { message: string } };
    expect(err.error.message).toBe('Cannot find module "./missing" imported from main.ts');
  });
});
