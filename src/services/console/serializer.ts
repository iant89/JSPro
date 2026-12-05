import type { SerializedEntry, SerializedValue } from "../../types/execution";

/**
 * Turns any runtime value into the bounded, structured-clone-safe SerializedValue the Console
 * renders. Pure and dependency-free (types only) so the Execution worker and the preview iframe
 * can both bundle it. It never invokes getters and never throws: whatever cannot be read becomes
 * an "unserializable" summary rather than invented data.
 */

export interface SerializeLimits {
  /** Nesting levels expanded below the root. */
  maxDepth: number;
  /** Items per array/set, entries per object/map. */
  maxItems: number;
  /** Characters kept of a string. */
  maxStringLength: number;
  /** Total values visited in one call; past it containers are cut. */
  maxNodes: number;
}

export const DEFAULT_LIMITS: SerializeLimits = { maxDepth: 4, maxItems: 100, maxStringLength: 10_000, maxNodes: 2_000 };

type Ref = object;

function constructorName(value: object): string {
  try {
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto === null) return "Object";
    const ctor = (proto as { constructor?: unknown }).constructor;
    return typeof ctor === "function" && ctor.name !== "" ? ctor.name : "Object";
  } catch {
    return "Object";
  }
}

function tag(value: object): string {
  return Object.prototype.toString.call(value).slice(8, -1);
}

function describe(value: unknown): string {
  try {
    return String(value);
  } catch {
    return "[object]";
  }
}

export function serializeValue(value: unknown, limits: Partial<SerializeLimits> = {}): SerializedValue {
  const lim = { ...DEFAULT_LIMITS, ...limits };
  let nodes = 0;
  /** Containers being expanded, outermost first. A circular reference's refId is its target's index here. */
  const ancestors: Ref[] = [];

  const walk = (v: unknown, depth: number): SerializedValue => {
    nodes++;
    switch (typeof v) {
      case "undefined":
        return { type: "undefined" };
      case "boolean":
        return { type: "boolean", value: v };
      case "number":
        if (Number.isNaN(v)) return { type: "number", value: "NaN" };
        if (v === Infinity) return { type: "number", value: "Infinity" };
        if (v === -Infinity) return { type: "number", value: "-Infinity" };
        return Object.is(v, -0) ? { type: "number", value: "-0" } : { type: "number", value: v };
      case "bigint":
        return { type: "bigint", value: v.toString() };
      case "string":
        return v.length > lim.maxStringLength
          ? { type: "string", value: v.slice(0, lim.maxStringLength), truncated: true }
          : { type: "string", value: v };
      case "symbol":
        return { type: "symbol", description: v.description ?? "" };
      case "function":
        return { type: "function", name: typeof v.name === "string" ? v.name : "" };
      default:
        break;
    }
    if (v === null) return { type: "null" };
    return walkObject(v as object, depth);
  };

  const walkObject = (obj: object, depth: number): SerializedValue => {
    const at = ancestors.indexOf(obj);
    if (at !== -1) return { type: "circular", refId: at };
    try {
      if (obj instanceof Error) return serializeError(obj);
      if (obj instanceof Date) {
        const t = obj.getTime();
        return { type: "date", iso: Number.isNaN(t) ? "Invalid Date" : obj.toISOString() };
      }
      if (obj instanceof RegExp) return { type: "regexp", source: obj.source, flags: obj.flags };
      const kind = tag(obj);
      if (kind === "Promise" || kind === "WeakMap" || kind === "WeakSet" || kind === "WeakRef") {
        return { type: "unserializable", summary: kind === "Promise" ? "Promise {…}" : `${kind} {…}` };
      }
      const cut = depth >= lim.maxDepth || nodes >= lim.maxNodes;
      ancestors.push(obj);
      try {
        if (Array.isArray(obj)) return serializeArray(obj, cut, depth);
        if (ArrayBuffer.isView(obj) && !(obj instanceof DataView)) {
          return serializeArray(Array.from(obj as unknown as ArrayLike<unknown>), cut, depth);
        }
        if (obj instanceof Map) return serializeMap(obj, cut, depth);
        if (obj instanceof Set) return serializeSet(obj, cut, depth);
        return serializePlain(obj, cut, depth);
      } finally {
        ancestors.pop();
      }
    } catch (err) {
      // Proxies and exotic objects can throw from any trap.
      return { type: "unserializable", summary: `[${describe(err instanceof Error ? err.message : "unreadable value")}]` };
    }
  };

  const serializeError = (err: Error): SerializedValue => {
    const out: SerializedValue = { type: "error", name: String(err.name), message: String(err.message) };
    if (typeof err.stack === "string") out.stack = err.stack.length > lim.maxStringLength ? err.stack.slice(0, lim.maxStringLength) : err.stack;
    return out;
  };

  const serializeArray = (arr: unknown[], cut: boolean, depth: number): SerializedValue => {
    const length = arr.length;
    if (cut) return { type: "array", length, items: [], ...(length > 0 ? { truncated: true } : {}) };
    const take = Math.min(length, lim.maxItems);
    const items: SerializedValue[] = [];
    for (let i = 0; i < take; i++) items.push(walk(arr[i], depth + 1));
    return { type: "array", length, items, ...(take < length ? { truncated: true } : {}) };
  };

  const serializeMap = (map: Map<unknown, unknown>, cut: boolean, depth: number): SerializedValue => {
    const entries: [SerializedValue, SerializedValue][] = [];
    if (!cut) {
      for (const [k, val] of map) {
        if (entries.length >= lim.maxItems) break;
        entries.push([walk(k, depth + 1), walk(val, depth + 1)]);
      }
    }
    return { type: "map", size: map.size, entries, ...(entries.length < map.size ? { truncated: true } : {}) };
  };

  const serializeSet = (set: Set<unknown>, cut: boolean, depth: number): SerializedValue => {
    const values: SerializedValue[] = [];
    if (!cut) {
      for (const val of set) {
        if (values.length >= lim.maxItems) break;
        values.push(walk(val, depth + 1));
      }
    }
    return { type: "set", size: set.size, values, ...(values.length < set.size ? { truncated: true } : {}) };
  };

  const serializePlain = (obj: object, cut: boolean, depth: number): SerializedValue => {
    const className = constructorName(obj);
    const keys = Object.keys(obj);
    const entries: SerializedEntry[] = [];
    if (!cut) {
      for (const key of keys) {
        if (entries.length >= lim.maxItems) break;
        const desc = Object.getOwnPropertyDescriptor(obj, key);
        if (desc === undefined) continue;
        if ("value" in desc) entries.push({ key, value: walk(desc.value, depth + 1) });
        else entries.push({ key, value: { type: "unserializable", summary: desc.get !== undefined ? "[Getter]" : "[Setter]" } });
      }
    }
    return { type: "object", className, entries, ...(entries.length < keys.length ? { truncated: true } : {}) };
  };

  return walk(value, 0);
}

/** Plain text for a value, used for the Console's one-line previews and for copying. */
export function previewText(value: SerializedValue): string {
  switch (value.type) {
    case "undefined":
      return "undefined";
    case "null":
      return "null";
    case "boolean":
    case "number":
      return String(value.value);
    case "bigint":
      return `${value.value}n`;
    case "string":
      return value.value;
    case "symbol":
      return `Symbol(${value.description})`;
    case "function":
      return value.name === "" ? "ƒ (anonymous)" : `ƒ ${value.name}`;
    case "array":
      return `Array(${value.length})`;
    case "object":
      return value.className;
    case "map":
      return `Map(${value.size})`;
    case "set":
      return `Set(${value.size})`;
    case "date":
      return value.iso;
    case "regexp":
      return `/${value.source}/${value.flags}`;
    case "error":
      return value.message === "" ? value.name : `${value.name}: ${value.message}`;
    case "circular":
      return "[Circular]";
    case "unserializable":
      return value.summary;
  }
}
