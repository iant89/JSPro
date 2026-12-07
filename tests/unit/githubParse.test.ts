import { describe, expect, it } from "vitest";
import { parseRepoInput, refCandidates } from "../../src/services/github/parseRepoInput";

describe("parseRepoInput", () => {
  it.each([
    ["octo/hello", "octo", "hello"],
    ["https://github.com/octo/hello", "octo", "hello"],
    ["https://github.com/octo/hello/", "octo", "hello"],
    ["https://github.com/octo/hello.git", "octo", "hello"],
    ["github.com/octo/hello?tab=readme#x", "octo", "hello"],
    ["  http://www.github.com/octo/hello  ", "octo", "hello"],
    ["octo/hello.js", "octo", "hello.js"],
  ])("accepts %s", (input, owner, repo) => {
    expect(parseRepoInput(input)).toEqual({ owner, repo, treeSegments: [] });
  });

  it("reads tree refs and paths", () => {
    expect(parseRepoInput("https://github.com/o/r/tree/main")?.treeSegments).toEqual(["main"]);
    expect(parseRepoInput("https://github.com/o/r/tree/feat/x/src/lib")?.treeSegments).toEqual(["feat", "x", "src", "lib"]);
    expect(parseRepoInput("https://github.com/o/r/tree/a%2Fb")?.treeSegments).toEqual(["a/b"]);
  });

  it.each(["", "octo", "https://example.com/o/r", "o/r/extra", "https://github.com/o/r/blob/main/x", "https://github.com/o/r/tree", "-o/r", "o/..", "o r/x"])(
    "rejects %j",
    (input) => expect(parseRepoInput(input)).toBeNull(),
  );

  it("lists ref candidates longest first, at most five", () => {
    const parsed = parseRepoInput("https://github.com/o/r/tree/a/b/c/d/e/f/g")!;
    const c = refCandidates(parsed);
    expect(c).toHaveLength(5);
    expect(c[0]).toEqual({ ref: "a/b/c/d/e/f/g", subdir: "" });
    expect(c[1]).toEqual({ ref: "a/b/c/d/e/f", subdir: "g" });
    expect(c[4]).toEqual({ ref: "a/b/c", subdir: "d/e/f/g" });
  });
});
