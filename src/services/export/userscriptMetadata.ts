import type {
  LineEnding,
  MetadataLine,
  MetadataProblem,
  UserscriptDirective,
  UserscriptMetadata,
} from "../../types";

/**
 * Pure parser/serializer for the `// ==UserScript==` metadata block.
 * Works on string offsets; no DOM. Every untouched line keeps its exact bytes
 * (text and its own line ending), so an unedited source round-trips exactly.
 */

const OPEN_RE = /^[ \t]*\/\/[ \t]*==UserScript==[ \t]*$/;
const CLOSE_RE = /^[ \t]*\/\/[ \t]*==\/UserScript==[ \t]*$/;
const DIRECTIVE_RE = /^([ \t]*\/\/[ \t]*)@(\S+)([ \t]*)(.*)$/;

interface RawLine {
  text: string;
  eol: string;
  start: number;
}

export interface MetadataDirectiveInput {
  key: string;
  value: string;
  /** Used verbatim only if it still parses to the same key and value. */
  raw?: string;
}

export interface MetadataTemplateFields {
  name?: string;
  namespace?: string;
  version?: string;
  description?: string;
  match?: string;
  grant?: string;
}

function splitLines(source: string): RawLine[] {
  const out: RawLine[] = [];
  const re = /\r\n|\n|\r/g;
  let start = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    out.push({ text: source.slice(start, m.index), eol: m[0], start });
    start = m.index + m[0].length;
  }
  out.push({ text: source.slice(start), eol: "", start });
  return out;
}

function parseDirectiveLine(raw: string): { key: string; value: string; prefix: string; gap: string } | null {
  const m = DIRECTIVE_RE.exec(raw);
  if (!m) return null;
  return { prefix: m[1]!, key: m[2]!, gap: m[3]!, value: m[4]!.trim() };
}

function locate(source: string): { lines: RawLine[]; open: number; close: number; bom: number } | { lines: RawLine[]; open: number; close: -1; bom: number } | null {
  const lines = splitLines(source);
  const bom = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const text = i === 0 && bom ? l.text.slice(1) : l.text;
    if (OPEN_RE.test(text)) {
      for (let j = i + 1; j < lines.length; j++) {
        if (CLOSE_RE.test(lines[j]!.text)) return { lines, open: i, close: j, bom };
      }
      return { lines, open: i, close: -1, bom };
    }
  }
  return null;
}

/** Reports a marker without a usable block (currently: unterminated). */
export function findMetadataProblem(source: string): MetadataProblem | null {
  const loc = locate(source);
  if (loc && loc.close === -1) return { error: "unterminated", line: loc.open };
  return null;
}

export function parseUserscript(source: string): UserscriptMetadata | null {
  const loc = locate(source);
  if (!loc || loc.close === -1) return null;
  const { lines, open, close, bom } = loc;
  const body: MetadataLine[] = [];
  const directives: UserscriptDirective[] = [];
  for (let i = open + 1; i < close; i++) {
    const raw = lines[i]!.text;
    const d = parseDirectiveLine(raw);
    if (d) {
      body.push({ kind: "directive", key: d.key, value: d.value, raw });
      directives.push({ key: d.key, value: d.value, raw });
    } else {
      body.push({ kind: "other", raw });
    }
  }
  const openLine = lines[open]!;
  const closeLine = lines[close]!;
  return {
    directives,
    lines: body,
    blockStart: openLine.start + bom,
    blockEnd: closeLine.start + closeLine.text.length,
    startLine: open,
    endLine: close,
    lineEnding: (openLine.eol || "\n") as LineEnding,
  };
}

interface Element {
  text: string;
  eol: string;
  /** index into the old directive list, or -1 for other/marker lines */
  dir: number;
}

interface Style {
  prefix: string;
  column: number | null;
  gap: string;
}

function detectStyle(old: { prefix: string; key: string; gap: string; value: string }[]): Style {
  if (old.length === 0) return { prefix: "// ", column: null, gap: " " };
  const valued = old.filter((d) => d.value !== "");
  const prefix = old[0]!.prefix;
  if (valued.length === 0) return { prefix, column: null, gap: " " };
  const widths = valued.map((d) => d.key.length + 1 + d.gap.length);
  const aligned = valued.length > 1 && widths.every((w) => w === widths[0]) && !valued.some((d) => d.gap.includes("\t"));
  return { prefix, column: aligned ? widths[0]! : null, gap: valued[0]!.gap || " " };
}

function formatDirective(key: string, value: string, style: Style): string {
  if (value === "") return `${style.prefix}@${key}`;
  const head = `@${key}`;
  if (style.column !== null && head.length < style.column) {
    return `${style.prefix}${head.padEnd(style.column, " ")}${value}`;
  }
  return `${style.prefix}${head}${style.gap}${value}`;
}

function lcsMatches(a: readonly { key: string; value: string }[], b: readonly { key: string; value: string }[]): Map<number, number> {
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  const same = (i: number, j: number) => a[i]!.key === b[j]!.key && a[i]!.value === b[j]!.value;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] = same(i, j) ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const out = new Map<number, number>();
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (same(i, j)) {
      out.set(i++, j++);
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i++;
    else j++;
  }
  return out;
}

/**
 * The new block text only (opening marker through closing marker, no line
 * ending after it), for previews and line-range replacement.
 */
export function blockText(source: string, directives: readonly MetadataDirectiveInput[]): string {
  const meta = parseUserscript(source);
  if (!meta) return "";
  const lines = splitLines(source);
  const oldDirs: { prefix: string; key: string; gap: string; value: string; idx: number }[] = [];
  const elements: Element[] = [];
  for (let i = meta.startLine; i <= meta.endLine; i++) {
    const l = lines[i]!;
    const text = i === 0 && source.charCodeAt(0) === 0xfeff ? l.text.slice(1) : l.text;
    const d = i > meta.startLine && i < meta.endLine ? parseDirectiveLine(text) : null;
    if (d) {
      elements.push({ text, eol: l.eol, dir: oldDirs.length });
      oldDirs.push({ ...d, idx: elements.length - 1 });
    } else {
      elements.push({ text, eol: l.eol, dir: -1 });
    }
  }
  const style = detectStyle(oldDirs);
  const eol = meta.lineEnding;
  const render = (d: MetadataDirectiveInput): string => {
    if (d.raw !== undefined && !/[\r\n]/.test(d.raw)) {
      const p = parseDirectiveLine(d.raw);
      if (p && p.key === d.key && p.value === d.value) return d.raw;
    }
    return formatDirective(d.key, d.value, style);
  };

  const matches = lcsMatches(oldDirs, directives);
  const replace = new Map<number, MetadataDirectiveInput | null>();
  const after = new Map<number, MetadataDirectiveInput[]>(); // old dir idx -> inserts after
  const head: MetadataDirectiveInput[] = []; // inserts before the first old directive
  const addAfter = (anchor: number, ds: MetadataDirectiveInput[]) => {
    if (ds.length === 0) return;
    if (anchor < 0) head.push(...ds);
    else after.set(anchor, [...(after.get(anchor) ?? []), ...ds]);
  };

  let po = -1;
  let pn = -1;
  const anchors = [...matches.entries(), [oldDirs.length, directives.length] as [number, number]];
  for (const [no, nn] of anchors) {
    const oldGap: number[] = [];
    for (let i = po + 1; i < no; i++) oldGap.push(i);
    const newGap = directives.slice(pn + 1, nn);
    const k = Math.min(oldGap.length, newGap.length);
    for (let x = 0; x < k; x++) replace.set(oldGap[x]!, newGap[x]!);
    for (let x = k; x < oldGap.length; x++) replace.set(oldGap[x]!, null);
    addAfter(k > 0 ? oldGap[k - 1]! : po, newGap.slice(k));
    po = no;
    pn = nn;
  }

  const out: { text: string; eol: string }[] = [];
  const emitInserts = (ds: MetadataDirectiveInput[]) => {
    for (const d of ds) out.push({ text: render(d), eol });
  };
  const closeIdx = elements.length - 1;
  let headDone = false;
  elements.forEach((el, ei) => {
    if (el.dir >= 0) {
      if (!headDone) {
        emitInserts(head);
        headDone = true;
      }
      if (replace.has(el.dir)) {
        const r = replace.get(el.dir);
        if (r) out.push({ text: render(r), eol: el.eol });
      } else {
        out.push({ text: el.text, eol: el.eol });
      }
      const extra = after.get(el.dir);
      if (extra) emitInserts(extra);
      return;
    }
    if (ei === closeIdx && !headDone) {
      emitInserts(head);
      headDone = true;
    }
    out.push({ text: el.text, eol: el.eol });
  });
  // Never emit an ending after the closing marker: the caller owns what follows.
  return out.map((o, i) => (i === out.length - 1 ? o.text : o.text + o.eol)).join("");
}

/** Returns the full new source with the block replaced; unchanged when there is no block. */
export function updateMetadata(source: string, directives: readonly MetadataDirectiveInput[]): string {
  const meta = parseUserscript(source);
  if (!meta) return source;
  return source.slice(0, meta.blockStart) + blockText(source, directives) + source.slice(meta.blockEnd);
}

/** Removes the block's lines and the line ending after the closing line; all other bytes stay. */
export function removeMetadata(source: string): string {
  const meta = parseUserscript(source);
  if (!meta) return source;
  const lines = splitLines(source);
  const closing = lines[meta.endLine]!;
  const end = closing.start + closing.text.length + closing.eol.length;
  return source.slice(0, meta.blockStart) + source.slice(end);
}

/** A fresh block (no trailing line ending) for a file without one. */
export function createMetadataBlock(fields: MetadataTemplateFields, lineEnding: LineEnding): string {
  const row = (key: string, value: string) => `// ${("@" + key).padEnd(12, " ")}${value}`.trimEnd();
  return [
    "// ==UserScript==",
    row("name", fields.name ?? ""),
    row("namespace", fields.namespace ?? ""),
    row("version", fields.version ?? "0.1.0"),
    row("description", fields.description ?? ""),
    row("match", fields.match ?? ""),
    row("grant", fields.grant ?? "none"),
    "// ==/UserScript==",
  ].join(lineEnding);
}
