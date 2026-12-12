import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { diagnosticsActions } from "../../src/app/appStore";
import { ProblemsTab } from "../../src/components/BottomDock/tabs/ProblemsTab";
import { partitionHidden } from "../../src/app/slices/diagnostics";
import type { CompilerClient } from "../../src/services/diagnostics/CompilerClient";
import { startDiagnostics } from "../../src/services/diagnostics/startDiagnostics";
import type { Diagnostic } from "../../src/types/diagnostics";
import { renderWithServices } from "./testUtils";

function diag(partial: Partial<Diagnostic> & Pick<Diagnostic, "id" | "category" | "message">): Diagnostic {
  return { fileId: "f1" as never, source: "semantic", fingerprint: partial.id, startOffset: 0, startLine: 1, startColumn: 1, ...partial };
}

const W1 = diag({ id: "w1", category: "warning", code: "TS2367", message: "This comparison appears to be unintentional." });
const W2 = diag({ id: "w2", category: "warning", code: "TS2367", message: "Another comparison.", startOffset: 10, startLine: 2 });
const W3 = diag({ id: "w3", category: "warning", code: "TS2339", message: "Property 'x' does not exist.", startOffset: 20, startLine: 3 });
const E1 = diag({ id: "e1", category: "error", code: "TS2367", message: "Comparison error under @ts-check.", startOffset: 30, startLine: 4 });

describe("partitionHidden", () => {
  it("hides warnings by code or occurrence and never hides errors", () => {
    const all = [W1, W2, W3, E1];
    expect(partitionHidden(all, { codes: ["TS2367"], fingerprints: [] }).items.map((d) => d.id)).toEqual(["w3", "e1"]);
    const one = partitionHidden(all, { codes: [], fingerprints: ["w2"] });
    expect(one.hiddenItems.map((d) => d.id)).toEqual(["w2"]);
    expect(partitionHidden(all, { codes: ["TS2367"], fingerprints: ["e1"] }).items.map((d) => d.id)).toContain("e1");
  });
  it("matches an occurrence by its loose fingerprint, so moving it keeps it hidden", () => {
    const moved = { ...W1, fingerprint: "other-bucket", looseFingerprint: "loose" };
    expect(partitionHidden([moved], { codes: [], fingerprints: ["loose"] }).hiddenItems).toHaveLength(1);
  });
});

async function setup() {
  const utils = renderWithServices(<ProblemsTab />);
  const project = await utils.workspace.projects.create("P");
  await utils.workspace.projects.open(project.id);
  const handle = startDiagnostics(utils.store, utils.workspace.files, { dispose() {} } as unknown as CompilerClient, new Promise<void>(() => {}));
  vi.spyOn(utils.workspace.files, "pathOf").mockReturnValue("a.js");
  act(() => diagnosticsActions.setResult(utils.store, { version: 1, diagnostics: [W1, W2, W3, E1], durationMs: 1 }));
  return { ...utils, project, handle };
}

describe("hiding warnings in the Problems tab", () => {
  it("hides one occurrence from the context menu, updates counts, and persists it on the project", async () => {
    const user = userEvent.setup();
    const { store, workspace, project, handle } = await setup();
    expect(store.getState().diagnostics.counts.warning).toBe(3);
    fireEvent.contextMenu(screen.getByRole("button", { name: /This comparison appears/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Hide this warning" }));
    await waitFor(() => expect(store.getState().diagnostics.counts.warning).toBe(2));
    expect(store.getState().diagnostics.items.map((d) => d.id)).not.toContain("w1");
    expect(workspace.projects.get(project.id)?.hiddenWarnings).toEqual({ codes: [], fingerprints: ["w1"] });
    expect(screen.queryByRole("button", { name: /This comparison appears/ })).toBeNull();
    handle.dispose();
  });

  it("hides every warning with a code, keeps errors, and can show them again", async () => {
    const user = userEvent.setup();
    const { store, handle } = await setup();
    fireEvent.contextMenu(screen.getByRole("button", { name: /Another comparison/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Hide all TS2367 warnings" }));
    await waitFor(() => expect(store.getState().diagnostics.hiddenItems).toHaveLength(2));
    expect(store.getState().diagnostics.items.map((d) => d.id)).toEqual(["w3", "e1"]);
    const toggle = screen.getByRole("button", { name: /Show hidden \(2\)/ });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    const hidden = screen.getByRole("button", { name: /^hidden warning: Another comparison/ });
    fireEvent.contextMenu(hidden);
    await user.click(await screen.findByRole("menuitem", { name: "Show this warning again" }));
    await waitFor(() => expect(store.getState().diagnostics.hiddenItems).toHaveLength(0));
    expect(store.getState().diagnostics.counts.warning).toBe(3);
    handle.dispose();
  });

  it("errors have no hide menu, and the menu opens from the keyboard (Menu key sends contextmenu with detail 0)", async () => {
    const { handle } = await setup();
    const errorButton = screen.getByRole("button", { name: /^error: Comparison error/ });
    expect(errorButton).not.toHaveAttribute("aria-haspopup");
    fireEvent.contextMenu(errorButton);
    expect(screen.queryByRole("menu")).toBeNull();
    const warning = screen.getByRole("button", { name: /Property 'x'/ });
    expect(warning).toHaveAttribute("aria-haspopup", "menu");
    fireEvent.contextMenu(warning, { detail: 0 });
    const menu = await screen.findByRole("menu", { name: "Warning actions" });
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Hide this warning", "Hide all TS2339 warnings"]);
    handle.dispose();
  });
});
