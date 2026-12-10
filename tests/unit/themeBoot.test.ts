import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { THEMES } from "../../src/services/theme/themes";

const html = readFileSync(join(__dirname, "../../index.html"), "utf8");

describe("index.html boot script", () => {
  it("allow-list maps exactly the registered themes to their theme-color", () => {
    const match = /var themes = (\{[^}]*\});/.exec(html);
    expect(match, "boot allow-list not found").not.toBeNull();
    const boot = JSON.parse(match![1]!) as Record<string, string>;
    expect(boot).toEqual(Object.fromEntries(THEMES.map((t) => [t.id, t.metaThemeColor])));
  });

  it("has a splash palette for every non-default theme", () => {
    for (const t of THEMES) {
      if (t.id === "dark-graphite") continue;
      expect(html).toContain(`:root[data-theme="${t.id}"] { --boot-bg: ${t.metaThemeColor};`);
    }
  });
});
