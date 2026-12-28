import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { uiActions } from "../../src/app/appStore";
import { SettingsDialog } from "../../src/components/Settings/SettingsDialog";
import { StatusBar } from "../../src/components/StatusBar/StatusBar";
import { startDiagnostics } from "../../src/services/diagnostics/startDiagnostics";
import type { CompilerClient } from "../../src/services/diagnostics/CompilerClient";
import { renderWithServices } from "./testUtils";

async function setup(ui: React.ReactElement) {
  const utils = renderWithServices(ui);
  await act(async () => {
    await utils.workspace.start();
  });
  return utils;
}

describe("analysis mode selector", () => {
  it("offers two options, defaults to JavaScript, and changes the active project through the command", async () => {
    const user = userEvent.setup();
    const { store, workspace } = await setup(<SettingsDialog />);
    act(() => uiActions.openSettings(store, "diagnostics"));
    const group = screen.getByRole("radiogroup", { name: /Analysis mode/ });
    const radios = screen.getAllByRole("radio").filter((r) => group.contains(r));
    expect(radios.map((r) => r.textContent)).toEqual(["JavaScript", "JavaScript + type checking"]);
    expect(radios[0]).toHaveAttribute("aria-checked", "true");

    await user.click(radios[1]!);
    const id = workspace.projects.activeProjectId!;
    await waitFor(() => expect(workspace.projects.get(id)?.analysisMode).toBe("javascript-checked"));
    await waitFor(() => expect(radios[1]).toHaveAttribute("aria-checked", "true"));
    expect(radios[0]).toHaveAttribute("aria-checked", "false");
    expect(group).toHaveTextContent("TypeScript files (.ts, .tsx) are always checked strictly");
  });
});

describe("analysis mode indicator", () => {
  it("shows a fixed TypeScript (strict) label for .ts files", async () => {
    const { store, workspace } = await setup(<StatusBar />);
    const ts = workspace.files.list().find((f) => f.name === "main.ts")!;
    act(() => store.setState((s) => ({ ...s, workspace: { ...s.workspace, activeFileId: ts.id } })));
    expect(screen.getByTestId("analysis-mode")).toHaveTextContent("TypeScript (strict)");
  });

  it("follows the project mode and @ts-check / @ts-nocheck as the file is edited", async () => {
    const { store, workspace } = await setup(<StatusBar />);
    const projectId = workspace.projects.activeProjectId!;
    const js = await workspace.files.createFile(projectId, null, "a.js", "let x = 1;");
    act(() => store.setState((s) => ({ ...s, workspace: { ...s.workspace, activeFileId: js.id } })));
    expect(screen.getByTestId("analysis-mode")).toHaveTextContent(/^JavaScript$/);

    act(() => workspace.files.update(js.id, "// @ts-check\nlet x = 1;"));
    expect(screen.getByTestId("analysis-mode")).toHaveTextContent("JavaScript · @ts-check");
    act(() => workspace.files.update(js.id, "// @ts-nocheck\nlet x = 1;"));
    expect(screen.getByTestId("analysis-mode")).toHaveTextContent("JavaScript · no check");
    act(() => workspace.files.update(js.id, "let x = 1;"));

    await act(async () => {
      await workspace.projects.setAnalysisMode(projectId, "javascript-checked");
    });
    expect(screen.getByTestId("analysis-mode")).toHaveTextContent("JavaScript + type checking");
  });

  it("renders nothing for a file that is not a script", async () => {
    const { store, workspace } = await setup(<StatusBar />);
    const html = workspace.files.list().find((f) => f.name === "index.html")!;
    act(() => store.setState((s) => ({ ...s, workspace: { ...s.workspace, activeFileId: html.id } })));
    expect(screen.queryByTestId("analysis-mode")).toBeNull();
    expect(screen.getByTestId("file-language")).toHaveTextContent("HTML");
  });

  it("shows no separate language for scripts, whose analysis mode already names it", async () => {
    const { store, workspace } = await setup(<StatusBar />);
    const ts = workspace.files.list().find((f) => f.name === "main.ts")!;
    act(() => store.setState((s) => ({ ...s, workspace: { ...s.workspace, activeFileId: ts.id } })));
    expect(screen.queryByTestId("file-language")).toBeNull();
  });
});

describe("startDiagnostics and the analysis mode", () => {
  it("sends the project's mode with every sync and re-analyzes when it changes", async () => {
    const { store, workspace } = await setup(<div />);
    const projectId = workspace.projects.activeProjectId!;
    const syncFiles = vi.fn(async () => {});
    const analyze = vi.fn(async (version: number) => ({ version, diagnostics: [], statements: [], durationMs: 0 }));
    const handle = startDiagnostics(store, workspace.files, { syncFiles, analyze, dispose: () => {} } as unknown as CompilerClient, Promise.resolve());
    try {
      await handle.service.runNow();
      expect(syncFiles).toHaveBeenLastCalledWith(expect.anything(), expect.any(Number), "javascript");
      const before = syncFiles.mock.calls.length;
      await act(async () => {
        await workspace.projects.setAnalysisMode(projectId, "javascript-checked");
      });
      await waitFor(() => expect(syncFiles.mock.calls.length).toBe(before + 1));
      expect(syncFiles).toHaveBeenLastCalledWith(expect.anything(), expect.any(Number), "javascript-checked");
    } finally {
      handle.dispose();
    }
  });
});
