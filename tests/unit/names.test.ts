import { describe, expect, it } from "vitest";
import { checkName, hasSupportedExtension, nameKey } from "../../src/services/files/names";

describe("checkName", () => {
  it("accepts supported file names and any sane folder name", () => {
    for (const n of ["a.js", "a.mjs", "a.cjs", "a.ts", "a.tsx", "a.jsx", "a.html", "a.css", "a.json", "UPPER.TS"]) {
      expect(checkName(n, "file")).toBeNull();
    }
    expect(checkName("src", "folder")).toBeNull();
    expect(checkName("my folder.v2", "folder")).toBeNull();
  });

  it("rejects empty, reserved, slashed, padded and control-character names", () => {
    expect(checkName("", "folder")).toBe("empty");
    expect(checkName("   ", "folder")).toBe("empty");
    expect(checkName(".", "folder")).toBe("reserved");
    expect(checkName("..", "folder")).toBe("reserved");
    expect(checkName("a/b.js", "file")).toBe("invalid-characters");
    expect(checkName("a\\b.js", "file")).toBe("invalid-characters");
    expect(checkName(" a.js", "file")).toBe("invalid-characters");
    expect(checkName("a\u0000.js", "file")).toBe("invalid-characters");
    expect(checkName("x".repeat(256), "folder")).toBe("too-long");
  });

  it("requires a supported extension on files only", () => {
    expect(checkName("notes.txt", "file")).toBe("unsupported-extension");
    expect(checkName("noext", "file")).toBe("unsupported-extension");
    expect(checkName(".js", "file")).toBe("unsupported-extension");
    expect(checkName("notes.txt", "folder")).toBeNull();
    expect(hasSupportedExtension("x.JSON")).toBe(true);
  });

  it("compares names case-insensitively", () => {
    expect(nameKey("A.JS")).toBe(nameKey("a.js"));
  });
});
