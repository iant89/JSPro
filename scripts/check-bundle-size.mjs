#!/usr/bin/env node
// Fails when the entry chunk (the one index.html loads) exceeds the budget.
// Usage: node scripts/check-bundle-size.mjs [distDir] [budgetKB]
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const dist = process.argv[2] ?? "dist";
const budgetKB = Number(process.argv[3] ?? process.env.BUNDLE_BUDGET_KB ?? 600);
const KB = 1000; // Vite reports decimal kB; budget uses the same unit.

const html = readFileSync(join(dist, "index.html"), "utf8");
const match = html.match(/<script[^>]*type="module"[^>]*src="[^"]*?(assets\/[^"]+\.js)"/);
if (!match) {
  console.error("check-bundle-size: no entry module script found in dist/index.html");
  process.exit(2);
}
const size = statSync(join(dist, match[1])).size;
const kb = size / KB;
const line = `entry chunk ${match[1]}: ${kb.toFixed(2)} kB (budget ${budgetKB} kB)`;
if (kb > budgetKB) {
  console.error(`FAIL ${line}`);
  process.exit(1);
}
console.log(`OK ${line}`);
