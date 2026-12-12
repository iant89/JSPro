import { describe, expect, it } from "vitest";
import raw from "../../src/data/changelog.json";
import { parseChangelog } from "../../src/services/changelog/changelog";

const valid = {
  schema: 1,
  entries: [{ date: "2026-12-12", pr: 1, commit: "abc1234", title: "T", changes: [{ type: "added", text: "x" }] }],
};

describe("parseChangelog", () => {
  it("accepts a valid file and the PR number is optional", () => {
    expect(parseChangelog(valid).entries).toHaveLength(1);
    const { pr: _pr, ...noPr } = valid.entries[0]!;
    expect(parseChangelog({ schema: 1, entries: [noPr] }).entries[0]?.pr).toBeUndefined();
  });

  it.each([
    ["wrong schema", { schema: 2, entries: [] }],
    ["not an object", []],
    ["bad date", { schema: 1, entries: [{ ...valid.entries[0], date: "12/12/2026" }] }],
    ["bad hash", { schema: 1, entries: [{ ...valid.entries[0], commit: "XYZ" }] }],
    ["no changes", { schema: 1, entries: [{ ...valid.entries[0], changes: [] }] }],
    ["unknown type", { schema: 1, entries: [{ ...valid.entries[0], changes: [{ type: "fixed", text: "x" }] }] }],
    ["empty text", { schema: 1, entries: [{ ...valid.entries[0], changes: [{ type: "added", text: " " }] }] }],
    ["bad pr", { schema: 1, entries: [{ ...valid.entries[0], pr: 0 }] }],
  ])("rejects %s", (_name, input) => {
    expect(() => parseChangelog(input)).toThrow();
  });
});

describe("src/data/changelog.json", () => {
  const changelog = parseChangelog(raw);

  it("is valid, newest first, with no duplicate PR numbers", () => {
    const dates = changelog.entries.map((e) => e.date);
    expect(dates).toEqual([...dates].sort().reverse());
    const prs = changelog.entries.flatMap((e) => (e.pr === undefined ? [] : [e.pr]));
    expect(new Set(prs).size).toBe(prs.length);
  });

  it("keeps each line short enough to read on a phone", () => {
    for (const entry of changelog.entries) {
      for (const change of entry.changes) expect(change.text.length, `${entry.commit}: ${change.text}`).toBeLessThanOrEqual(260);
    }
  });
});
