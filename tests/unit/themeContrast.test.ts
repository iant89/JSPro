import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { THEMES } from "../../src/services/theme/themes";

/** WCAG 2.x contrast gate for every theme file. A theme cannot merge below AA. */
type RGB = [number, number, number];

const THEME_DIR = join(__dirname, "../../src/styles/themes");

function parseColor(value: string): { rgb: RGB; alpha: number } {
  const v = value.trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(v);
  if (hex?.[1]) {
    const n = hex[1];
    return { rgb: [parseInt(n.slice(0, 2), 16), parseInt(n.slice(2, 4), 16), parseInt(n.slice(4, 6), 16)], alpha: 1 };
  }
  const fn = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(v);
  if (fn) {
    const a = fn[4] === undefined ? 1 : fn[4].endsWith("%") ? parseFloat(fn[4]) / 100 : parseFloat(fn[4]);
    return { rgb: [Number(fn[1]), Number(fn[2]), Number(fn[3])], alpha: a };
  }
  throw new Error(`Unsupported colour: ${value}`);
}

function blend(top: { rgb: RGB; alpha: number }, bottom: RGB): RGB {
  return [0, 1, 2].map((i) => top.rgb[i]! * top.alpha + bottom[i]! * (1 - top.alpha)) as RGB;
}

function luminance([r, g, b]: RGB): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function ratio(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Reads `--name: value;` pairs from the theme's own :root block (the first rule). */
function readTokens(css: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  for (const m of css.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/gi)) tokens[m[1]!] = m[2]!.trim();
  return tokens;
}

const files = readdirSync(THEME_DIR).filter((f) => f.endsWith(".css"));

const SYNTAX = ["keyword", "string", "number", "comment", "function", "definition", "type", "property", "tag", "operator", "meta", "invalid"];
const SURFACES = ["bg", "surface", "surface-raised"];
const TEXTS = ["text", "text-muted", "accent", "error", "warning", "info", "success"];
const EDITOR = [
  "active-line", "active-gutter", "selection", "bracket-match", "bracket-mismatch", "selection-match",
  "search-match", "search-selected", "problem-focus", "statement-active",
];

describe("theme files", () => {
  it("has a file for every registered theme and none unregistered", () => {
    expect(files.sort()).toEqual(THEMES.map((t) => `${t.id}.css`).sort());
  });

  for (const def of THEMES) {
    describe(def.id, () => {
      const tokens = readTokens(readFileSync(join(THEME_DIR, `${def.id}.css`), "utf8"));
      const color = (name: string) => {
        const raw = tokens[`--${name}`];
        if (raw === undefined) throw new Error(`${def.id} is missing --${name}`);
        return parseColor(raw);
      };
      const solid = (name: string) => color(name).rgb;
      const minText = def.contrast === "more" ? 7 : 4.5;

      it("defines every token", () => {
        for (const n of [...SURFACES, ...TEXTS, "border", "border-strong", "accent-contrast", "focus", "scrim"].map((x) => `color-${x}`)) {
          expect(tokens[`--${n}`], n).toBeDefined();
        }
        for (const n of EDITOR) expect(tokens[`--editor-${n}`], n).toBeDefined();
        for (const n of SYNTAX) expect(tokens[`--syntax-${n}`], n).toBeDefined();
        expect(tokens["--shadow-popover"]).toBeDefined();
      });

      it("matches the registry's meta theme-color", () => {
        expect(solid("color-bg")).toEqual(parseColor(def.metaThemeColor).rgb);
      });

      for (const surface of SURFACES) {
        for (const text of TEXTS) {
          const min = text === "text" || text === "text-muted" ? minText : 4.5;
          it(`--color-${text} on --color-${surface} is at least ${min}:1`, () => {
            expect(ratio(solid(`color-${text}`), solid(`color-${surface}`))).toBeGreaterThanOrEqual(min);
          });
        }
      }

      it("accent-contrast on accent is at least 4.5:1", () => {
        expect(ratio(solid("color-accent-contrast"), solid("color-accent"))).toBeGreaterThanOrEqual(4.5);
      });

      it("border-strong and focus are at least 3:1 on bg", () => {
        expect(ratio(solid("color-border-strong"), solid("color-bg"))).toBeGreaterThanOrEqual(3);
        expect(ratio(solid("color-focus"), solid("color-bg"))).toBeGreaterThanOrEqual(3);
      });

      for (const name of SYNTAX) {
        it(`--syntax-${name} is at least 4.5:1 on the editor background, active line and selection`, () => {
          const fg = solid(`syntax-${name}`);
          const bg = solid("color-bg");
          expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
          expect(ratio(fg, blend(color("editor-active-line"), bg))).toBeGreaterThanOrEqual(4.5);
          expect(ratio(fg, blend(color("editor-selection"), bg))).toBeGreaterThanOrEqual(4.5);
        });
      }
    });
  }
});
