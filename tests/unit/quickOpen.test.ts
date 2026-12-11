import { describe, expect, it } from "vitest";
import { filterQuickOpen } from "../../src/services/quickOpen";

const files = [
  { id: "1", name: "main.ts", path: "main.ts" },
  { id: "2", name: "helper.ts", path: "src/lib/helper.ts" },
  { id: "3", name: "style.css", path: "src/style.css" },
  { id: "4", name: "index.html", path: "index.html" },
];

describe("filterQuickOpen", () => {
  it("lists everything sorted by path for an empty query", () => {
    expect(filterQuickOpen(files, " ").map((f) => f.id)).toEqual(["4", "1", "2", "3"]);
  });
  it("ranks name prefix, then name substring, then path, then subsequence", () => {
    expect(filterQuickOpen(files, "s").map((f) => f.id)[0]).toBe("3");
    expect(filterQuickOpen(files, "lib").map((f) => f.id)).toEqual(["2"]);
    expect(filterQuickOpen(files, "hlp").map((f) => f.id)).toEqual(["2"]);
    expect(filterQuickOpen(files, "ts").map((f) => f.id)).toEqual(["1", "2", "3"]);
  });
  it("is case-insensitive and returns nothing when nothing matches", () => {
    expect(filterQuickOpen(files, "MAIN").map((f) => f.id)).toEqual(["1"]);
    expect(filterQuickOpen(files, "zzz")).toEqual([]);
  });
});
