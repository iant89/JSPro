import { describe, expect, it, vi } from "vitest";
import { installConsole, type ConsoleEntryBody, type ConsoleLike } from "../../src/services/console/consoleHook";
import { previewText, serializeValue } from "../../src/services/console/serializer";

describe("serializeValue", () => {
  it("handles primitives, including the awkward numbers", () => {
    expect(serializeValue(undefined)).toEqual({ type: "undefined" });
    expect(serializeValue(null)).toEqual({ type: "null" });
    expect(serializeValue(NaN)).toEqual({ type: "number", value: "NaN" });
    expect(serializeValue(-Infinity)).toEqual({ type: "number", value: "-Infinity" });
    expect(serializeValue(-0)).toEqual({ type: "number", value: "-0" });
    expect(serializeValue(10n)).toEqual({ type: "bigint", value: "10" });
    expect(serializeValue(Symbol("s"))).toEqual({ type: "symbol", description: "s" });
    expect(serializeValue(function foo() {})).toEqual({ type: "function", name: "foo" });
  });

  it("truncates long strings and says so", () => {
    const v = serializeValue("x".repeat(50), { maxStringLength: 10 });
    expect(v).toEqual({ type: "string", value: "x".repeat(10), truncated: true });
  });

  it("serializes arrays, objects, maps, sets, dates, regexps and errors", () => {
    const v = serializeValue({ a: [1, "b"], m: new Map([["k", 1]]), s: new Set([1]), d: new Date(0), r: /x/g, e: new TypeError("bad") });
    expect(v.type).toBe("object");
    if (v.type !== "object") return;
    const byKey = Object.fromEntries(v.entries.map((e) => [e.key, e.value]));
    expect(byKey["a"]).toEqual({ type: "array", length: 2, items: [{ type: "number", value: 1 }, { type: "string", value: "b" }] });
    expect(byKey["m"]).toMatchObject({ type: "map", size: 1 });
    expect(byKey["s"]).toMatchObject({ type: "set", size: 1 });
    expect(byKey["d"]).toEqual({ type: "date", iso: "1970-01-01T00:00:00.000Z" });
    expect(byKey["r"]).toEqual({ type: "regexp", source: "x", flags: "g" });
    expect(byKey["e"]).toMatchObject({ type: "error", name: "TypeError", message: "bad" });
  });

  it("marks circular references with their ancestor's depth", () => {
    const a: Record<string, unknown> = {};
    a["self"] = a;
    const v = serializeValue(a);
    expect(v).toMatchObject({ type: "object", entries: [{ key: "self", value: { type: "circular", refId: 0 } }] });
  });

  it("cuts by depth and by item count, marking truncation", () => {
    const deep = serializeValue({ a: { b: { c: 1 } } }, { maxDepth: 1 });
    expect(deep).toMatchObject({ entries: [{ value: { type: "object", entries: [], truncated: true } }] });
    const wide = serializeValue([1, 2, 3, 4], { maxItems: 2 });
    expect(wide).toMatchObject({ type: "array", length: 4, truncated: true });
    if (wide.type === "array") expect(wide.items).toHaveLength(2);
  });

  it("never calls getters and never throws on hostile objects", () => {
    const getter = vi.fn(() => 1);
    const o = {};
    Object.defineProperty(o, "g", { get: getter, enumerable: true });
    expect(serializeValue(o)).toMatchObject({ entries: [{ key: "g", value: { type: "unserializable", summary: "[Getter]" } }] });
    expect(getter).not.toHaveBeenCalled();
    const bad = new Proxy({}, { ownKeys: () => { throw new Error("nope"); } });
    expect(serializeValue(bad).type).toBe("unserializable");
    expect(serializeValue(Promise.resolve(1))).toMatchObject({ type: "unserializable" });
  });

  it("produces readable previews", () => {
    expect(previewText(serializeValue(new RangeError("kaboom")))).toBe("RangeError: kaboom");
    expect(previewText(serializeValue([1, 2]))).toBe("Array(2)");
  });
});

describe("installConsole", () => {
  function setup(max?: number) {
    const entries: ConsoleEntryBody[] = [];
    const orig = vi.fn();
    const target: ConsoleLike = { log: orig, group: vi.fn(), groupEnd: vi.fn(), time: vi.fn(), timeEnd: vi.fn() };
    let t = 0;
    const restore = installConsole(target, { emit: (e) => entries.push(e), idPrefix: "r", now: () => (t += 5), ...(max ? { maxEntries: max } : {}) });
    const c = target as unknown as Record<string, (...a: unknown[]) => void>;
    return { entries, orig, target, c, restore };
  }

  it("emits serialized entries and still calls the original method", () => {
    const { entries, orig, c } = setup();
    c["log"]!("hi", { a: 1 });
    expect(orig).toHaveBeenCalledWith("hi", { a: 1 });
    expect(entries[0]).toMatchObject({ id: "r:0", level: "log", depth: 0, args: [{ type: "string", value: "hi" }, { type: "object" }] });
  });

  it("tracks group depth, and ignores an unmatched groupEnd", () => {
    const { entries, c } = setup();
    c["groupEnd"]!();
    c["group"]!("G");
    c["log"]!("in");
    c["groupEnd"]!();
    c["log"]!("out");
    expect(entries.map((e) => [e.level, e.depth])).toEqual([["group", 0], ["log", 1], ["groupEnd", 0], ["log", 0]]);
  });

  it("measures time, assert, count and clear", () => {
    const { entries, c } = setup();
    c["time"]!("t");
    c["timeEnd"]!("t");
    c["timeEnd"]!("missing");
    c["assert"]!(true, "no");
    c["assert"]!(false, "yes");
    c["count"]!();
    c["count"]!();
    c["clear"]!();
    expect(entries[1]).toMatchObject({ level: "timeEnd", label: "t", args: [{ type: "string", value: "t: 10 ms" }] });
    expect(entries[2]?.args[0]).toMatchObject({ value: "Timer 'missing' does not exist" });
    expect(entries[3]).toMatchObject({ level: "error" });
    expect(entries.slice(4).map((e) => e.level)).toEqual(["log", "log", "clear"]);
    expect(entries[5]?.args[0]).toMatchObject({ value: "default: 2" });
  });

  it("stops at the entry limit with one notice, and restore puts the originals back", () => {
    const { entries, c, target, orig, restore } = setup(2);
    for (let i = 0; i < 5; i++) c["log"]!(i);
    expect(entries.map((e) => e.level)).toEqual(["log", "log", "warn"]);
    restore();
    expect(target["log"]).toBe(orig);
  });
});
