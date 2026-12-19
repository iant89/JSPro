/// <reference types="vitest/config" />
import { build, defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";

// GitHub Pages serves the site from https://<user>.github.io/JSPro/ (case-sensitive).
const PAGES_BASE = "/JSPro/";

/**
 * Public base path. Defaults to the Pages path; set JSPRO_BASE=/ to deploy at a domain root (for example on a
 * self-hosted platform). Normalised to start and end with exactly one slash.
 */
function resolveBase(): string {
  const raw = process.env.JSPRO_BASE?.trim();
  if (!raw) return PAGES_BASE;
  return `/${raw.replace(/^\/+|\/+$/g, "")}/`.replace(/^\/\/$/, "/");
}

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

  /** Commit SHA of this build: CI provides GITHUB_SHA, local builds ask git. "dev" disables the update check. */
  function resolveBuildId(command: string): string {
    if (command !== "build") return "dev";
    const fromEnv = process.env.GITHUB_SHA?.trim();
    if (fromEnv) return fromEnv;
    try {
      return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || "dev";
    } catch {
      return "dev";
    }
  }

  /** Emits `version.json` next to index.html so a running page can ask which build is deployed. */
  function versionManifest(buildId: string): Plugin {
    return {
      name: "jspro-version-manifest",
      apply: "build",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ version: buildId }) + "\n" });
      },
    };
}

export default defineConfig(({ command, isPreview }) => {
  const buildId = resolveBuildId(command);
  return {
  // Dev server uses "/"; production builds and `vite preview` use the Pages base.
  base: command === "build" || isPreview === true ? resolveBase() : "/",
  define: { __BUILD_ID__: JSON.stringify(buildId) },
  plugins: [react(), iifeText(), versionManifest(buildId)],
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
};
});
