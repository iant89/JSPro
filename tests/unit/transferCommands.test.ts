import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerTransferCommands } from "../../src/app/transferCommands";
import { buildMenuModel } from "../../src/components/TopBar/menuModel";
import { createServices } from "./testUtils";

const picked = vi.hoisted(() => ({ files: [] as { name: string; bytes: Uint8Array }[] }));
vi.mock("../../src/services/import/pickFiles", () => ({ pickFiles: async () => picked.files }));
const downloads = vi.hoisted(() => ({ calls: [] as { name: string; blob: Blob }[] }));
vi.mock("../../src/services/export/download", () => ({
  downloadBlob: (name: string, blob: Blob) => downloads.calls.push({ name, blob }),
}));

async function setup() {
  const s = createServices();
  registerTransferCommands(s.commands, () => s.workspace);
  await s.workspace.start();
  return s;
}

beforeEach(() => {
  picked.files = [];
  downloads.calls = [];
});

describe("transfer commands", () => {
  it("appear in the File menu", async () => {
    const { commands } = await setup();
    const file = buildMenuModel(commands).find((m) => m.category === "File");
    expect(file?.items.map((i) => i.title)).toEqual(["Import Files", "Export File", "Export Project (ZIP)"]);
  });

  it("Export File is disabled until a file is active, then downloads its exact text", async () => {
    const { commands, store, workspace } = await setup();
    expect(commands.isEnabled("file.exportFile")).toBe(false);
    const file = workspace.files.list()[0]!;
    workspace.files.update(file.id, "a\r\nb  \r\n");
    store.setState((s) => ({ ...s, workspace: { ...s.workspace, openFileIds: [file.id], activeFileId: file.id } }));
    expect(commands.isEnabled("file.exportFile")).toBe(true);
    await commands.execute("file.exportFile");
    expect(downloads.calls).toHaveLength(1);
    expect(downloads.calls[0]!.name).toBe(file.name);
    expect(await downloads.calls[0]!.blob.text()).toBe("a\r\nb  \r\n");
  });

  it("Export Project (ZIP) downloads <project>.zip", async () => {
    const { commands } = await setup();
    await commands.execute("file.exportProjectZip");
    expect(downloads.calls[0]!.name).toBe("My First Project.zip");
    expect(downloads.calls[0]!.blob.size).toBeGreaterThan(0);
  });

  it("Import Files adds files, opens the first, and reports skipped ones", async () => {
    const { commands, store, workspace } = await setup();
    const enc = new TextEncoder();
    picked.files = [
      { name: "new.js", bytes: enc.encode("x\r\n") },
      { name: "logo.png", bytes: enc.encode("x") },
    ];
    await commands.execute("file.importFiles");
    const node = workspace.files.findByPath(workspace.files.activeProjectId!, "new.js");
    expect(node?.kind === "file" && node.content).toBe("x\r\n");
    expect(store.getState().workspace.activeFileId).toBe(node?.id);
    const messages = store.getState().notifications.items.map((n) => n.message);
    expect(messages.some((m) => m.startsWith("Imported 1 file."))).toBe(true);
    expect(messages.some((m) => m.includes("Skipped logo.png"))).toBe(true);
  });
});
