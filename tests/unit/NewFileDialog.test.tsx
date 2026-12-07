import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { NewFileDialog } from "../../src/components/Dialogs/NewFileDialog";
import { useStoreSelector } from "../../src/hooks/useStoreSelector";
import { renderWithServices } from "./testUtils";

function Mount() {
  const open = useStoreSelector((s) => s.projectDialogs.newFileOpen);
  return open ? <NewFileDialog /> : null;
}

async function setup() {
  const utils = renderWithServices(<Mount />);
  await act(async () => {
    await utils.workspace.start();
  });
  await act(async () => {
    await utils.commands.execute("file.newFile");
  });
  return utils;
}

const nameBox = () => screen.getByRole("textbox", { name: "File name" }) as HTMLInputElement;
const radios = () => screen.getAllByRole("radio").map((r) => (r.closest("label")?.textContent ?? ""));

describe("NewFileDialog", () => {
  it("opens with the name focused and Blank selected, and Enter creates a blank file", async () => {
    const user = userEvent.setup();
    const { workspace, store } = await setup();
    expect(nameBox()).toHaveFocus();
    expect(screen.getByRole("radio", { name: /Blank/ })).toBeChecked();
    await user.type(nameBox(), "util.ts{Enter}");
    await waitFor(() => expect(workspace.files.list().some((f) => f.name === "util.ts")).toBe(true));
    const created = workspace.files.list().find((f) => f.name === "util.ts")!;
    expect(created.content).toBe("");
    expect(store.getState().workspace.activeFileId).toBe(created.id);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lists templates grouped, and choosing one sets the extension and keeps the base name", async () => {
    const user = userEvent.setup();
    const { workspace } = await setup();
    for (const group of ["Scripts", "Web", "Data", "Userscripts"]) {
      expect(screen.getByRole("group", { name: group })).toBeInTheDocument();
    }
    await user.type(nameBox(), "page");
    await user.click(screen.getByRole("radio", { name: /HTML page/ }));
    expect(nameBox().value).toBe("page.html");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create" }));
    await waitFor(() => expect(workspace.files.list().some((f) => f.name === "page.html")).toBe(true));
    const file = workspace.files.list().find((f) => f.name === "page.html")!;
    expect(file.content).toContain("<!doctype html>".toLowerCase());
  });

  it("keeps the caret position inside the base name when a template is chosen", async () => {
    const user = userEvent.setup();
    await setup();
    await user.type(nameBox(), "widget");
    nameBox().setSelectionRange(3, 3);
    await user.click(screen.getByRole("radio", { name: /TypeScript module/ }));
    expect(nameBox().value).toBe("widget.ts");
    expect(nameBox().selectionStart).toBe(3);
  });

  it("filters the list by the typed extension and falls back to Blank", async () => {
    const user = userEvent.setup();
    await setup();
    await user.type(nameBox(), "a");
    await user.click(screen.getByRole("radio", { name: /TypeScript class/ }));
    await user.clear(nameBox());
    await user.type(nameBox(), "a.css");
    expect(radios().some((t) => /Blank/.test(t))).toBe(true);
    expect(radios().some((t) => /TypeScript class/.test(t))).toBe(false);
    expect(radios().some((t) => /CSS/.test(t))).toBe(true);
    expect(screen.getByRole("radio", { name: /Blank/ })).toBeChecked();
  });

  it("filters multi-dot names by their real extension and partial extensions by prefix", async () => {
    const user = userEvent.setup();
    await setup();
    await user.type(nameBox(), "app.test.ts");
    expect(radios().some((t) => /TypeScript class/.test(t))).toBe(true);
    expect(radios().some((t) => /CSS/.test(t))).toBe(false);
    await user.clear(nameBox());
    await user.type(nameBox(), "a.t");
    expect(radios().some((t) => /TypeScript module/.test(t))).toBe(true);
    expect(radios().some((t) => /React component \(TSX\)/.test(t))).toBe(true);
    expect(radios().some((t) => /JSON/.test(t))).toBe(false);
  });

  it("shows bad-name and duplicate errors inline and stays open", async () => {
    const user = userEvent.setup();
    const { workspace } = await setup();
    await user.type(nameBox(), "main.ts{Enter}");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.clear(nameBox());
    await user.type(nameBox(), "bad/name.ts{Enter}");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(workspace.files.list().some((f) => f.name.includes("bad"))).toBe(false);
  });

  it("closes on Cancel without creating anything", async () => {
    const user = userEvent.setup();
    const { workspace } = await setup();
    const before = workspace.files.list().length;
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(workspace.files.list().length).toBe(before);
  });
});
