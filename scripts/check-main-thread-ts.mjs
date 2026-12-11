#!/usr/bin/env node
// Fails when TypeScript compiler code is reachable from index.html without a dynamic import.
// `typescript` belongs in the Compiler worker only (CLAUDE.md, ARCHITECTURE D8). Chunks reached
// through `new Worker(...)` or `import(...)` are not part of the boot graph and are not scanned.
// Usage: node scripts/check-main-thread-ts.mjs [distDir]
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";

/** Names that only the TypeScript compiler bundle defines. Any one of them in a boot chunk is a leak. */
export const TS_MARKERS = ["createSourceFile", "versionMajorMinor", "transpileModule", "createLanguageService"];

/** Asset paths (relative to dist, posix) that index.html loads: module scripts and modulepreload links. */
export function entryAssets(html) {
  const out = new Set();
  const tags = html.match(/<(?:script|link)\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const isScript = /^<script/i.test(tag) && /type\s*=\s*["']module["']/i.test(tag);
    const isPreload = /^<link/i.test(tag) && /rel\s*=\s*["']modulepreload["']/i.test(tag);
    if (!isScript && !isPreload) continue;
    const m = tag.match(/(?:src|href)\s*=\s*["']([^"']+\.js)["']/i);
    const asset = m?.[1].match(/assets\/.+\.js$/)?.[0];
    if (asset !== undefined) out.add(asset);
  }
  return [...out];
}

/** Static `import ... from "./x.js"`, `import "./x.js"` and `export ... from "./x.js"` specifiers (not `import(...)`). */
export function staticImports(code) {
  const out = new Set();
  const re = /(?:^|[;}\s])(?:import|export)\s*(?:[\w$*{][^"'`;()]*?\s*from\s*)?["']([^"']+\.js)["']/g;
  for (let m = re.exec(code); m !== null; m = re.exec(code)) out.add(m[1]);
  return [...out];
}

/** Walks the static import graph from the entry assets. `read(path)` returns the chunk text or null. */
export function bootChunks(entries, read) {
  const seen = new Set();
  const queue = [...entries];
  while (queue.length > 0) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    const code = read(file);
    if (code === null) continue;
    seen.add(file);
    for (const spec of staticImports(code)) {
      if (!spec.startsWith(".")) continue;
      queue.push(posix.normalize(posix.join(posix.dirname(file), spec)));
    }
  }
  return [...seen];
}

/** Returns `{ file, marker }` for every boot chunk that contains a TypeScript marker. */
export function findTsLeaks(chunks, read) {
  const leaks = [];
  for (const file of chunks) {
    const code = read(file) ?? "";
    for (const marker of TS_MARKERS) if (code.includes(marker)) leaks.push({ file, marker });
  }
  return leaks;
}

export function checkDist(dist) {
  const html = readFileSync(join(dist, "index.html"), "utf8");
  const read = (file) => (existsSync(join(dist, file)) ? readFileSync(join(dist, file), "utf8") : null);
  const entries = entryAssets(html);
  const chunks = bootChunks(entries, read);
  return { entries, chunks, leaks: findTsLeaks(chunks, read) };
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dist = process.argv[2] ?? "dist";
  const { entries, chunks, leaks } = checkDist(dist);
  if (entries.length === 0) {
    console.error("check-main-thread-ts: no module script found in dist/index.html");
    process.exit(2);
  }
  if (leaks.length > 0) {
    for (const l of leaks) console.error(`FAIL ${l.file} contains TypeScript compiler code (${l.marker})`);
    console.error("typescript must stay in the Compiler worker. Find the static import that pulls it into the boot graph.");
    process.exit(1);
  }
  console.log(`OK no TypeScript compiler code in ${chunks.length} boot chunk(s): ${chunks.join(", ")}`);
}
