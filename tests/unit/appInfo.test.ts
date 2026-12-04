import { describe, expect, it } from "vitest";
import pkgRaw from "../../package.json?raw";
import { APP_VERSION } from "../../src/app/appInfo";

describe("appInfo", () => {
  it("matches package.json version", () => {
    const pkg = JSON.parse(pkgRaw) as { version: string };
    expect(APP_VERSION).toBe(pkg.version);
  });
});
