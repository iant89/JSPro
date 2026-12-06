/// <reference types="vitest/config" />
import { build, defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// GitHub Pages serves the site from https://<user>.github.io/JSPro/ (case-sensitive).
const PAGES_BASE = "/JSPro/";

/**
 * `import code from "./file.ts?iife-text"` yields the file and its imports bundled into one minified
 * classic script, as a string. The preview iframe has no module graph of its own, so the console
 * bridge it runs is built here from the same sources the Execution worker uses.
 */
function iifeText(): Plugin {
  const SUFFIX = "?iife-text";
  const cache = new Map<string, Promise<string>>();
  return {
    name: "jspro-iife-text",
    // The bundle also contains the entry's imports, so any change while serving rebuilds it.
    watchChange() {
      cache.clear();
    },
    async load(id) {
      if (!id.endsWith(SUFFIX)) return null;
      const entry = id.slice(0, -SUFFIX.length);
      this.addWatchFile(entry);
      let code = cache.get(entry);
      if (code === undefined) {
        code = build({
          configFile: false,
          logLevel: "silent",
          build: {
            write: false,
            minify: true,
            target: "es2022",
            lib: { entry, formats: ["iife"], name: "jsproPreviewBridge" },
          },
        }).then((result) => {
          const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => ("output" in r ? r.output : []));
          const chunk = outputs.find((o) => o.type === "chunk");
          if (chunk === undefined || chunk.type !== "chunk") throw new Error(`iife-text: no output for ${entry}`);
          return chunk.code;
        });
        cache.set(entry, code);
      }
      return `export default ${JSON.stringify(await code)};`;
    },
  };
}

export default defineConfig(({ command, isPreview }) => ({
  // Dev server uses "/"; production builds and `vite preview` use the Pages base.
  base: command === "build" || isPreview === true ? PAGES_BASE : "/",
  plugins: [react(), iifeText()],
  worker: {
    format: "es",
  },
  build: {
    target: "es2022",
    sourcemap: true,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/unit/**/*.test.{ts,tsx}", "tests/integration/**/*.test.{ts,tsx}"],
    css: { modules: { classNameStrategy: "non-scoped" } },
    restoreMocks: true,
  },
}));
