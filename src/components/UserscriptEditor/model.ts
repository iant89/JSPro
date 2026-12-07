import type { UserscriptDirective } from "../../types";
import type { MetadataDirectiveInput } from "../../services/export/userscriptMetadata";

/** Pure form model for the Userscript Editor: directives in, form state, directives out. No DOM, no React. */

export const SINGLE_KEYS = ["name", "namespace", "version", "description", "run-at"] as const;
export type SingleKey = (typeof SINGLE_KEYS)[number];

export const LIST_KEYS = ["match", "include", "exclude", "grant", "require", "resource"] as const;
export type ListKey = (typeof LIST_KEYS)[number];

export const RUN_AT_VALUES = ["document-start", "document-body", "document-end", "document-idle", "context-menu"] as const;

/** Canonical order, used to place newly added directives next to related ones. */
const ORDER: readonly string[] = ["name", "namespace", "version", "description", "match", "include", "exclude", "grant", "run-at", "require", "resource"];

export interface SingleField {
  /** Index of the directive in the file this field was read from, or null when the file has none. */
  origin: number | null;
  value: string;
}

export interface ListRow {
  /** Stable React key. */
  id: number;
  /** Index of the directive this row was read from, or null for a row added in the form. */
  origin: number | null;
  /** The value, or the resource name. */
  value: string;
  /** Resource URL (only for `resource` rows). */
  url: string;
}

export interface FormState {
  single: Record<SingleKey, SingleField>;
  lists: Record<ListKey, ListRow[]>;
  /** Indexes of directives the form does not edit (kept as is). */
  other: number[];
}

const isSingle = (key: string): key is SingleKey => (SINGLE_KEYS as readonly string[]).includes(key);
const isList = (key: string): key is ListKey => (LIST_KEYS as readonly string[]).includes(key);

let nextRowId = 1;
export function newRowId(): number {
  return nextRowId++;
}

export function newRow(origin: number | null = null, value = "", url = ""): ListRow {
  return { id: newRowId(), origin, value, url };
}

function splitResource(value: string): { name: string; url: string } {
  const m = /^(\S+)\s+(.*)$/.exec(value);
  return m ? { name: m[1]!, url: m[2]!.trim() } : { name: value, url: "" };
}

export function formFromDirectives(directives: readonly UserscriptDirective[]): FormState {
  const single = Object.fromEntries(SINGLE_KEYS.map((k) => [k, { origin: null, value: "" } as SingleField])) as Record<SingleKey, SingleField>;
  const lists = Object.fromEntries(LIST_KEYS.map((k) => [k, [] as ListRow[]])) as Record<ListKey, ListRow[]>;
  const other: number[] = [];
  directives.forEach((d, i) => {
    if (isSingle(d.key) && single[d.key].origin === null) {
      single[d.key] = { origin: i, value: d.value };
    } else if (isList(d.key)) {
      if (d.key === "resource") {
        const r = splitResource(d.value);
        lists.resource.push(newRow(i, r.name, r.url));
      } else {
        lists[d.key].push(newRow(i, d.value));
      }
    } else {
      other.push(i);
    }
  });
  return { single, lists, other };
}

/** Comparable snapshot (row ids are not part of it) used to tell whether the form has unapplied edits. */
export function formSnapshot(form: FormState): string {
  return JSON.stringify({
    single: form.single,
    lists: Object.fromEntries(LIST_KEYS.map((k) => [k, form.lists[k].map((r) => [r.origin, r.value, r.url])])),
  });
}

/** Why the form cannot be applied (a resource row needs a one-word name and a URL), or null. */
export function formProblem(form: FormState): string | null {
  for (const row of form.lists.resource) {
    const name = row.value.trim();
    const url = row.url.trim();
    if (name === "" && url === "") continue;
    if (name === "" || url === "") return "Each resource needs both a name and a URL.";
    if (/\s/.test(name)) return "A resource name cannot contain spaces.";
  }
  return null;
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

function rowValue(key: ListKey, row: ListRow, original: UserscriptDirective | undefined): string {
  if (key !== "resource") return oneLine(row.value);
  const joined = `${oneLine(row.value)} ${oneLine(row.url)}`;
  // Unchanged resources keep their original spacing so their raw line survives.
  if (original !== undefined && original.value.split(/\s+/).join(" ") === joined) return original.value;
  return joined;
}

function isBlankRow(key: ListKey, row: ListRow): boolean {
  return oneLine(row.value) === "" && (key !== "resource" || oneLine(row.url) === "");
}

/**
 * The full directive list for `updateMetadata`/`blockText`. Edited directives keep their position,
 * removed ones disappear, directives the form does not edit are untouched, and new ones are placed
 * after the last directive that sorts at or before them in canonical order.
 */
export function directivesFromForm(original: readonly UserscriptDirective[], form: FormState): MetadataDirectiveInput[] {
  const rowByOrigin = new Map<number, { key: ListKey; row: ListRow }>();
  for (const key of LIST_KEYS) for (const row of form.lists[key]) if (row.origin !== null) rowByOrigin.set(row.origin, { key, row });
  const otherSet = new Set(form.other);

  const out: MetadataDirectiveInput[] = [];
  original.forEach((d, i) => {
    if (otherSet.has(i)) {
      out.push({ key: d.key, value: d.value, raw: d.raw });
      return;
    }
    const single = isSingle(d.key) && form.single[d.key].origin === i ? form.single[d.key] : null;
    if (single !== null) {
      const value = oneLine(single.value);
      if (value !== "") out.push({ key: d.key, value, raw: d.raw });
      return;
    }
    const entry = rowByOrigin.get(i);
    if (entry === undefined || isBlankRow(entry.key, entry.row)) return;
    out.push({ key: d.key, value: rowValue(entry.key, entry.row, d), raw: d.raw });
  });

  const additions: MetadataDirectiveInput[] = [];
  for (const key of ORDER) {
    if (isSingle(key)) {
      const f = form.single[key];
      if (f.origin === null && oneLine(f.value) !== "") additions.push({ key, value: oneLine(f.value) });
    } else if (isList(key)) {
      for (const row of form.lists[key]) {
        if (row.origin === null && !isBlankRow(key, row)) additions.push({ key, value: rowValue(key, row, undefined) });
      }
    }
  }
  for (const add of additions) {
    const rank = ORDER.indexOf(add.key);
    let at = 0;
    out.forEach((d, i) => {
      const r = ORDER.indexOf(d.key);
      if (r !== -1 && r <= rank) at = i + 1;
    });
    out.splice(at, 0, add);
  }
  return out;
}

/** True when the file name can hold a userscript block (the block is a comment in all of these). */
export const USERSCRIPT_EXTENSIONS = [".js", ".mjs", ".user.js", ".ts", ".tsx", ".jsx"] as const;
export function isUserscriptEditable(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return USERSCRIPT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}
