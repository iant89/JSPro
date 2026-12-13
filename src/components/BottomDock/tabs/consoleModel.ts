import type { ConsoleEntry, SerializedValue } from "../../../types/execution";
import { previewText } from "../../../services/console/serializer";

/** Pure helpers behind the Console tab's rendering. */

/** True when a value has children worth expanding. */
export function isExpandable(value: SerializedValue): boolean {
  switch (value.type) {
    case "array":
      return value.items.length > 0 || value.length > 0;
    case "object":
      return value.entries.length > 0 || value.truncated === true;
    case "map":
      return value.size > 0;
    case "set":
      return value.size > 0;
    case "error":
      return value.stack !== undefined && value.stack !== "";
    default:
      return false;
  }
}

/** A value as inline text: strings are quoted, containers show a few members. */
export function inlinePreview(value: SerializedValue, depth = 0): string {
  switch (value.type) {
    case "string":
      return `"${value.value.length > 40 ? `${value.value.slice(0, 40)}…` : value.value}"`;
    case "array": {
      if (depth > 0) return `Array(${value.length})`;
      const shown = value.items.slice(0, 5).map((v) => inlinePreview(v, depth + 1));
      const more = value.length > shown.length ? ", …" : "";
      return `(${value.length}) [${shown.join(", ")}${more}]`;
    }
    case "object": {
      if (depth > 0) return value.className === "Object" ? "{…}" : value.className;
      const shown = value.entries.slice(0, 4).map((e) => `${e.key}: ${inlinePreview(e.value, depth + 1)}`);
      const more = value.truncated === true || value.entries.length > 4 ? ", …" : "";
      const body = `{${shown.join(", ")}${more}}`;
      return value.className === "Object" ? body : `${value.className} ${body}`;
    }
    case "map":
      return depth > 0 ? `Map(${value.size})` : `Map(${value.size}) {${value.entries.slice(0, 3).map(([k, v]) => `${inlinePreview(k, 1)} => ${inlinePreview(v, 1)}`).join(", ")}${value.size > 3 ? ", …" : ""}}`;
    case "set":
      return depth > 0 ? `Set(${value.size})` : `Set(${value.size}) {${value.values.slice(0, 5).map((v) => inlinePreview(v, 1)).join(", ")}${value.size > 5 ? ", …" : ""}}`;
    default:
      return previewText(value);
  }
}

/** The text of a top-level argument: strings print raw, everything else as its preview. */
export function argText(value: SerializedValue): string {
  return value.type === "string" ? value.value : inlinePreview(value);
}

export interface TableModel {
  columns: string[];
  rows: { index: string; cells: (SerializedValue | undefined)[] }[];
  /** Header for a column of plain values (rows that are not objects). */
  hasValues: boolean;
  truncated: boolean;
}

/** console.table input: rows from an array or an object, columns from the union of the rows' keys. Null when the value is not tabular. */
export function tableModel(value: SerializedValue | undefined): TableModel | null {
  if (value === undefined) return null;
  let rows: { index: string; value: SerializedValue }[];
  let truncated = false;
  if (value.type === "array") {
    rows = value.items.map((v, i) => ({ index: String(i), value: v }));
    truncated = value.truncated === true;
  } else if (value.type === "object") {
    rows = value.entries.map((e) => ({ index: e.key, value: e.value }));
    truncated = value.truncated === true;
  } else return null;
  if (rows.length === 0) return null;

  const columns: string[] = [];
  let hasValues = false;
  const cellMaps = rows.map(({ value: v }) => {
    const cells = new Map<string, SerializedValue>();
    if (v.type === "object") v.entries.forEach((e) => cells.set(e.key, e.value));
    else if (v.type === "array") v.items.forEach((item, i) => cells.set(String(i), item));
    else hasValues = true;
    for (const key of cells.keys()) if (!columns.includes(key)) columns.push(key);
    return cells;
  });
  return {
    columns,
    hasValues,
    truncated,
    rows: rows.map((r, i) => ({
      index: r.index,
      cells: [
        ...columns.map((c) => cellMaps[i]?.get(c)),
        ...(hasValues ? [r.value.type === "object" || r.value.type === "array" ? undefined : r.value] : []),
      ],
    })),
  };
}

/** Plain text of one entry, for copy and for tests. */
export function entryText(entry: ConsoleEntry): string {
  if (entry.level === "group" && entry.args.length === 0) return entry.label ?? "console.group";
  return entry.args.map(argText).join(" ");
}

/** A serialized value as plain JSON-compatible data. Circular refs and non-JSON types become descriptive strings. */
function toPlain(value: SerializedValue): unknown {
  switch (value.type) {
    case "undefined":
      return null;
    case "null":
      return null;
    case "boolean":
      return value.value;
    case "number":
      return typeof value.value === "number" ? value.value : String(value.value);
    case "bigint":
      return value.value;
    case "string":
      return value.value;
    case "symbol":
      return value.description;
    case "function":
      return `[Function: ${value.name}]`;
    case "array":
      return value.items.map(toPlain);
    case "object": {
      const out: Record<string, unknown> = {};
      for (const e of value.entries) out[e.key] = toPlain(e.value);
      return out;
    }
    case "map":
      return value.entries.map(([k, v]) => [toPlain(k), toPlain(v)]);
    case "set":
      return value.values.map(toPlain);
    case "date":
      return value.iso;
    case "regexp":
      return `/${value.source}/${value.flags}`;
    case "error":
      return { name: value.name, message: value.message };
    case "circular":
      return "[Circular]";
    case "unserializable":
      return value.summary;
  }
}

/** The JSON value of one argument, or undefined when the argument is not JSON output (arrays, objects, strings holding a JSON object/array). */
function argJson(value: SerializedValue): unknown {
  if (value.type === "array" || value.type === "object") return toPlain(value);
  if (value.type === "string") {
    const t = value.value.trim();
    if ((t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"))) {
      try {
        const parsed: unknown = JSON.parse(t);
        if (typeof parsed === "object" && parsed !== null) return parsed;
      } catch {
        /* not JSON */
      }
    }
  }
  return undefined;
}

/**
 * Formatted JSON (2-space indent) for an entry that logged arrays, objects or JSON strings, else null.
 * One JSON argument copies as itself; several copy as an array of those arguments.
 */
export function entryJson(entry: ConsoleEntry): string | null {
  if (entry.level === "error" || entry.level === "group") return null;
  const parts = entry.args.map(argJson).filter((v) => v !== undefined);
  if (parts.length === 0) return null;
  return JSON.stringify(parts.length === 1 ? parts[0] : parts, null, 2);
}
