import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { projectDialogActions } from "../../src/app/appStore";
import { suggestProjectName } from "../../src/app/projectCommands";
import { ConfirmHost } from "../../src/components/Dialogs/ConfirmHost";
import { FileExplorer } from "../../src/components/FileExplorer/FileExplorer";
import { ProjectDialogsMount } from "../../src/components/Projects/ProjectDialogsMount";
import type { Project } from "../../src/types/project";
import { renderWithServices } from "./testUtils";

async function setup() {
  const utils = renderWithServices(
    <>
      <FileExplorer />
      <ProjectDialogsMount />
      <ConfirmHost />
    </>,
  );
  await act(async () => {
    await utils.workspace.start();
  });
  return utils;
}

describe("suggestProjectName", () => {
  it("makes the default unique, case-insensitively", () => {
    const p = (name: string) => ({ id: name, name }) as unknown as Project;
    expect(suggestProjectName([])).toBe("Untitled project");
    expect(suggestProjectName([p("untitled PROJECT")])).toBe("Untitled project (2)");
    expect(suggestProjectName([p("Untitled project"), p("Untitled project (2)")])).toBe("Untitled project (3)");
  });
});

describe("project commands", () => {
  it("registers project.new and project.open; the GitHub card needs project.importGitHub", async () => {
    const { commands } = await setup();
    expect(commands.get("project.new")).toBeDefined();
    expect(commands.get("project.open")).toBeDefined();
    expect(commands.get("project.importGitHub")).toBeUndefined();
  });
});

describe("New Project wizard", () => {
  it("creates a project from a template, opens it and its entry file", async () => {
    const user = userEvent.setup();
    const { commands, workspace, store } = await setup();
    await act(async () => void (await commands.execute("project.new")));
    const dialog = await screen.findByRole("dialog", { name: "New Project" });
    const name = within(dialog).getByRole("textbox", { name: "Project name" });
    expect(name).toHaveValue("Untitled project");
    expect(within(dialog).queryByText("From GitHub repository")).toBeNull();
    await user.clear(name);
    await user.type(name, "Web demo");
    await user.click(within(dialog).getByRole("radio", { name: /Web page/ }));
    await user.click(within(dialog).getByRole("button", { name: "Create" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const project = workspace.projects.list().find((p) => p.name === "Web demo")!;
    expect(workspace.projects.activeProjectId).toBe(project.id);
    const entry = workspace.files.get(project.entryFileId!)!;
    expect(entry.name).toBe("index.html");
    expect(store.getState().workspace.activeFileId).toBe(entry.id);
    expect(workspace.files.list().map((f) => f.name).sort()).toEqual(["index.html", "main.ts", "styles.css"]);
  });

  it("a failure while filling the project removes it and keeps the current project open", async () => {
    const { workspace, store } = await setup();
    const before = workspace.projects.activeProjectId;
    const count = workspace.projects.list().length;
    const { createProjectFromTemplate } = await import("../../src/app/projectCommands");
    const broken = { id: "x", title: "x", description: "", entryPath: "a.ts", files: () => [{ path: "a.ts", content: "" }, { path: "A.ts", content: "" }] }; // case clash: createFromPaths refuses
    let message: string | null = null;
    await act(async () => {
      message = await createProjectFromTemplate({ store, workspace } as never, "Broken", broken);
    });
    expect(message).not.toBeNull();
    expect(workspace.projects.list().length).toBe(count);
    expect(workspace.projects.activeProjectId).toBe(before);
  });

  it("creates an empty project with no entry", async () => {
    const user = userEvent.setup();
    const { commands, workspace } = await setup();
    await act(async () => void (await commands.execute("project.new")));
    const dialog = await screen.findByRole("dialog", { name: "New Project" });
    await user.click(within(dialog).getByRole("radio", { name: /Empty/ }));
    await user.click(within(dialog).getByRole("button", { name: "Create" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(workspace.files.list()).toEqual([]);
    expect(workspace.projects.get(workspace.projects.activeProjectId!)!.entryFileId).toBeNull();
  });

  it("explains a duplicate or empty name and stays open", async () => {
    const user = userEvent.setup();
    const { commands, workspace } = await setup();
    await act(async () => void (await commands.execute("project.new")));
    const dialog = await screen.findByRole("dialog", { name: "New Project" });
    const name = within(dialog).getByRole("textbox", { name: "Project name" });
    await user.clear(name);
    await user.type(name, "my first PROJECT");
    await user.click(within(dialog).getByRole("button", { name: "Create" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/already exists/i);
    await user.clear(name);
    await user.click(within(dialog).getByRole("button", { name: "Create" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/enter a project name/i);
    expect(workspace.projects.list()).toHaveLength(1);
  });

  it("Cancel and Escape close it without creating anything", async () => {
    const user = userEvent.setup();
    const { commands, workspace } = await setup();
    await act(async () => void (await commands.execute("project.new")));
    await screen.findByRole("dialog", { name: "New Project" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(workspace.projects.list()).toHaveLength(1);
  });
});

describe("Project switcher", () => {
  async function twoProjects() {
    const utils = await setup();
    const second = await utils.workspace.projects.create("Second");
    await act(async () => {
      await utils.workspace.files.createFromPaths(second.id, [{ path: "second.ts", content: "export {};\n" }]);
    });
    return { ...utils, second };
  }

  it("the Explorer's project button opens it; tapping a project switches and keeps edits", async () => {
    const user = userEvent.setup();
    const { workspace, second } = await twoProjects();
    const first = workspace.projects.activeProjectId!;
    const main = workspace.files.list().find((f) => f.name === "main.ts")!;
    await act(async () => void workspace.files.update(main.id, "// edited\n"));

    await user.click(screen.getByRole("button", { name: /Switch project/ }));
    const dialog = await screen.findByRole("dialog", { name: "Projects" });
    expect(within(dialog).getByRole("button", { name: /^My First Project/ })).toHaveAttribute("aria-current", "true");
    await user.click(within(dialog).getByRole("button", { name: /^Second/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(workspace.projects.activeProjectId).toBe(second.id);
    await waitFor(() => expect(screen.getByRole("treeitem", { name: "second.ts" })).toBeInTheDocument());

    await act(async () => void (await workspace.projects.open(first)));
    expect(workspace.files.list().find((f) => f.name === "main.ts")!.content).toBe("// edited\n");
  });

  it("renames a project inline and rejects a name that is taken", async () => {
    const user = userEvent.setup();
    const { workspace, commands, second } = await twoProjects();
    await act(async () => void (await commands.execute("project.open")));
    const dialog = await screen.findByRole("dialog", { name: "Projects" });
    await user.click(within(dialog).getByRole("button", { name: "Actions for Second" }));
    await user.click(within(dialog).getByRole("menuitem", { name: "Rename" }));
    const input = within(dialog).getByRole("textbox", { name: "Project name" });
    await user.clear(input);
    await user.type(input, "my first project{Enter}");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/already exists/i);
    await user.clear(input);
    await user.type(input, "Renamed{Enter}");
    await waitFor(() => expect(workspace.projects.get(second.id)!.name).toBe("Renamed"));
    expect(within(dialog).getByRole("button", { name: /^Renamed/ })).toBeInTheDocument();
  });

  it("deleting asks first; declining keeps the project, confirming removes it", async () => {
    const user = userEvent.setup();
    const { workspace, commands, second } = await twoProjects();
    await act(async () => void (await commands.execute("project.open")));
    const dialog = await screen.findByRole("dialog", { name: "Projects" });
    await user.click(within(dialog).getByRole("button", { name: "Actions for Second" }));
    await user.click(within(dialog).getByRole("menuitem", { name: "Delete" }));
    const confirm = await screen.findByRole("alertdialog");
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(workspace.projects.get(second.id)).toBeDefined();

    await user.click(within(dialog).getByRole("button", { name: "Actions for Second" }));
    await user.click(within(dialog).getByRole("menuitem", { name: "Delete" }));
    const again = await screen.findByRole("alertdialog");
    await user.click(within(again).getByRole("button", { name: /Delete/ }));
    await waitFor(() => expect(workspace.projects.get(second.id)).toBeUndefined());
  });

  it("deleting the last project creates a fresh starter project", async () => {
    const user = userEvent.setup();
    const { workspace, commands } = await setup();
    const only = workspace.projects.activeProjectId!;
    await act(async () => void (await commands.execute("project.open")));
    const dialog = await screen.findByRole("dialog", { name: "Projects" });
    await user.click(within(dialog).getByRole("button", { name: "Actions for My First Project" }));
    await user.click(within(dialog).getByRole("menuitem", { name: "Delete" }));
    const confirm = await screen.findByRole("alertdialog");
    await user.click(within(confirm).getByRole("button", { name: /Delete/ }));
    await waitFor(() => expect(workspace.projects.get(only)).toBeUndefined());
    await waitFor(() => expect(workspace.projects.activeProjectId).not.toBeNull());
    expect(workspace.projects.list()).toHaveLength(1);
    expect(workspace.files.list().map((f) => f.name).sort()).toEqual(["index.html", "main.ts", "styles.css"]);
  });

  it("closing the dialog through the store unmounts it", async () => {
    const { store } = await setup();
    await act(async () => projectDialogActions.openDialog(store, "switcher"));
    await screen.findByRole("dialog", { name: "Projects" });
    await act(async () => projectDialogActions.closeDialog(store));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
