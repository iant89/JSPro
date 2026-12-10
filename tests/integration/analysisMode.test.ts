import { describe, expect, it } from "vitest";
import { makeServices } from "./helpers";

describe("ProjectService analysis mode", () => {
  it("is absent by default, persists per project, and survives a reload", async () => {
    const s = makeServices();
    const a = await s.projects.create("A");
    const b = await s.projects.create("B");
    expect(s.projects.get(a.id)?.analysisMode).toBeUndefined();

    await s.projects.setAnalysisMode(a.id, "javascript-checked");
    expect(s.projects.get(a.id)?.analysisMode).toBe("javascript-checked");
    expect(s.projects.get(b.id)?.analysisMode).toBeUndefined();

    const again = s.reopen();
    await again.projects.init();
    expect(again.projects.get(a.id)?.analysisMode).toBe("javascript-checked");
    expect(again.projects.get(b.id)?.analysisMode).toBeUndefined();
  });

  it("stores the default as an absent field and notifies subscribers only on a change", async () => {
    const s = makeServices();
    const p = await s.projects.create("P");
    let events = 0;
    s.projects.subscribe(() => events++);
    await s.projects.setAnalysisMode(p.id, "javascript"); // already the default
    expect(events).toBe(0);
    await s.projects.setAnalysisMode(p.id, "javascript-checked");
    await s.projects.setAnalysisMode(p.id, "javascript");
    expect(events).toBe(2);
    expect("analysisMode" in s.projects.get(p.id)!).toBe(false);
    const stored = (await s.db.listProjects()).find((x) => x.id === p.id)!;
    expect("analysisMode" in stored).toBe(false);
  });

  it("rejects an unknown project", async () => {
    const s = makeServices();
    await expect(s.projects.setAnalysisMode("nope" as never, "javascript-checked")).rejects.toMatchObject({ code: "not-found" });
  });
});
