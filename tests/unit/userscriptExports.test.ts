import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildMenuModel, flattenMenuItems } from "../../src/components/TopBar/menuModel";
import { REVOKE_AFTER_MS, openSourceInNewTab, revokePendingTabUrl } from "../../src/services/export/openInNewTab";
import { transpileProject } from "../../src/services/diagnostics/transpile";
import { setCompilerClient } from "../../src/services/diagnostics/compilerRegistry";
import type { CompilerClient } from "../../src/services/diagnostics/CompilerClient";
import { openProducedInNewTab } from "../../src/services/export/openInNewTab";
import {
  UserscriptCompileError,
  buildCompiledUserscriptExport,
  looksLikeModule,
  type CompileFn,
  buildUserscriptExport,
  isUserscriptSourceName,
  userscriptBaseName,
} from "../../src/services/export/UserscriptExporter";
import { createServices } from "./testUtils";

const downloads = vi.hoisted(() => ({ calls: [] as { name: string; blob: Blob }[] }));
vi.mock("../../src/services/export/download", () => ({
  downloadBlob: (name: string, blob: Blob) => downloads.calls.push({ name, blob }),
}));

const bytes = async (b: Blob) => Array.from(new Uint8Array(await b.arrayBuffer()));
const BLOCK = "// ==UserScript==\r\n// @name   T\r\n// ==/UserScript==\r\n";
const SOURCE = "﻿" + BLOCK + "const  x = 1 ;  \r\nx";

describe("UserscriptExporter", () => {
  it("names", () => {
    expect(userscriptBaseName("a.user.js")).toBe("a");
    expect(userscriptBaseName("a.b.mjs")).toBe("a.b");
    expect(userscriptBaseName("noext")).toBe("noext");
    expect(isUserscriptSourceName("x.user.js")).toBe(true);
    expect(isUserscriptSourceName("x.mjs")).toBe(true);
    expect(isUserscriptSourceName("x.ts")).toBe(true);
    expect(isUserscriptSourceName("x.tsx")).toBe(true);
    expect(isUserscriptSourceName("x.jsx")).toBe(true);
    expect(isUserscriptSourceName("x.css")).toBe(false);
  });

  it("js and user.js export the exact bytes (BOM, CRLF, no trailing change)", async () => {
    const js = buildUserscriptExport("js", "s.user.js", SOURCE)!;
    expect(js.filename).toBe("s.js");
    expect(js.blob.type).toBe("text/javascript;charset=utf-8");
    expect(await bytes(js.blob)).toEqual(Array.from(new TextEncoder().encode(SOURCE)));
    expect(Array.from(new TextEncoder().encode(SOURCE)).slice(0, 3)).toEqual([0xef, 0xbb, 0xbf]);
    const user = buildUserscriptExport("userJs", "s.js", SOURCE)!;
    expect(user.filename).toBe("s.user.js");
    expect(user.text).toBe(SOURCE);
  });

  it("without metadata removes only the block and its line ending", () => {
    expect(buildUserscriptExport("withoutMetadata", "s.js", SOURCE)!.text).toBe("﻿const  x = 1 ;  \r\nx");
  });

  it("refuses block-dependent exports when there is no block", () => {
    expect(buildUserscriptExport("userJs", "s.js", "x")).toBeNull();
    expect(buildUserscriptExport("withoutMetadata", "s.js", "x")).toBeNull();
    expect(buildUserscriptExport("js", "s.js", "x")!.text).toBe("x");
  });
});

describe("openSourceInNewTab", () => {
  let revoked: string[];
  beforeEach(() => {
    vi.useFakeTimers();
    revoked = [];
    let n = 0;
    URL.createObjectURL = () => `blob:test/${++n}`;
    URL.revokeObjectURL = (u: string) => void revoked.push(u);
  });
  afterEach(() => {
    revokePendingTabUrl();
    vi.useRealTimers();
  });

  it("revokes after 60 s", () => {
    expect(openSourceInNewTab("x", () => ({}) as Window)).toBe(true);
    vi.advanceTimersByTime(REVOKE_AFTER_MS - 1);
    expect(revoked).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(revoked).toEqual(["blob:test/1"]);
  });

  it("revokes the previous URL on the next open and on pagehide", () => {
    openSourceInNewTab("x", () => ({}) as Window);
    openSourceInNewTab("y", () => ({}) as Window);
    expect(revoked).toEqual(["blob:test/1"]);
    window.dispatchEvent(new Event("pagehide"));
    expect(revoked).toEqual(["blob:test/1", "blob:test/2"]);
  });

  it("reports a blocked popup and revokes immediately", () => {
    expect(openSourceInNewTab("x", () => null)).toBe(false);
    expect(revoked).toEqual(["blob:test/1"]);
  });
});

describe("userscript export commands", () => {
  beforeEach(() => {
    downloads.calls = [];
  });

  async function setup(name: string, content: string) {
    const s = createServices();
    await s.workspace.start();
    const file = s.workspace.files.list()[0]!;
    await s.workspace.files.rename(file.id, name);
    s.workspace.files.update(file.id, content);
    s.store.setState((st) => ({ ...st, workspace: { ...st.workspace, openFileIds: [file.id], activeFileId: file.id } }));
    return s;
  }

  it("appear in the File > Userscript submenu", async () => {
    const { commands } = await setup("a.user.js", SOURCE);
    const file = buildMenuModel(commands).find((m) => m.category === "File");
    expect(flattenMenuItems(file?.entries ?? []).map((i) => i.title)).toEqual(
      expect.arrayContaining(["Export as .js", "Export as .user.js", "Export without Metadata", "Open in New Tab", "Copy Source"]),
    );
  });

  it("are enabled by extension and block", async () => {
    const withBlock = await setup("a.user.js", SOURCE);
    for (const id of ["exportJs", "exportUserJs", "exportWithoutMetadata", "openInNewTab", "copySource"])
      expect(withBlock.commands.isEnabled(`userscript.${id}`)).toBe(true);
    const noBlock = await setup("a.js", "x");
    expect(noBlock.commands.isEnabled("userscript.exportJs")).toBe(true);
    expect(noBlock.commands.isEnabled("userscript.copySource")).toBe(true);
    for (const id of ["exportUserJs", "exportWithoutMetadata", "openInNewTab"])
      expect(noBlock.commands.isEnabled(`userscript.${id}`)).toBe(false);
    const css = await setup("a.css", SOURCE);
    expect(css.commands.isEnabled("userscript.exportJs")).toBe(false);
  });

  it("export downloads the exact text", async () => {
    const { commands } = await setup("a.user.js", SOURCE);
    await commands.execute("userscript.exportUserJs");
    expect(downloads.calls[0]!.name).toBe("a.user.js");
    expect(await bytes(downloads.calls[0]!.blob)).toEqual(Array.from(new TextEncoder().encode(SOURCE)));
  });

  it("popup blocked shows a toast with a download action", async () => {
    const { commands, store } = await setup("a.user.js", SOURCE);
    URL.createObjectURL = () => "blob:t";
    URL.revokeObjectURL = () => {};
    const spy = vi.spyOn(window, "open").mockReturnValue(null);
    await commands.execute("userscript.openInNewTab");
    spy.mockRestore();
    const item = store.getState().notifications.items[0]!;
    expect(item.level).toBe("warning");
    expect(item.action).toEqual({ label: "Download .user.js", commandId: "userscript.exportUserJs" });
  });

  it("copy source reports clipboard failure", async () => {
    const { commands, store } = await setup("a.js", "x");
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("no")) }, configurable: true });
    await commands.execute("userscript.copySource");
    expect(store.getState().notifications.items[0]!.level).toBe("error");
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await commands.execute("userscript.copySource");
    expect(writeText).toHaveBeenCalledWith("x");
  });
});

// Real transpile logic (what the Compiler worker runs), without a Worker.
const compile: CompileFn = async (path, code) => {
  const out = transpileProject([{ fileId: "f", path, content: code }], path);
  return {
    code: out.modules[0]!.code,
    errors: out.diagnostics.filter((d) => d.category === "error").map((d) => d.message),
  };
};

describe("compiled userscript exports (.ts)", () => {
  const TS_BLOCK = "// ==UserScript==\r\n// @name   T\r\n// @match  *://x/*\r\n// ==/UserScript==\r\n";
  const TS_SOURCE = TS_BLOCK + "const n: number = 1;\nconsole.log(n);\n";

  it("puts the block on top byte for byte, CRLF kept, and compiles the rest", async () => {
    const out = (await buildCompiledUserscriptExport("userJs", "s.ts", TS_SOURCE, compile))!;
    expect(out.filename).toBe("s.user.js");
    expect(out.text.startsWith(TS_BLOCK)).toBe(true);
    expect(out.text.slice(TS_BLOCK.length)).toBe('"use strict";\nconst n = 1;\nconsole.log(n);\n');
    expect(out.looksLikeModule).toBe(false);
  });

  it("does not add export {} to a file without imports or exports", async () => {
    const out = (await buildCompiledUserscriptExport("js", "s.tsx", TS_SOURCE, compile))!;
    expect(out.text).not.toMatch(/export/);
    expect(out.filename).toBe("s.js");
  });

  it("without metadata is compiled code only; js without a block has no header", async () => {
    expect((await buildCompiledUserscriptExport("withoutMetadata", "s.ts", TS_SOURCE, compile))!.text).toBe(
      '"use strict";\nconst n = 1;\nconsole.log(n);\n',
    );
    expect((await buildCompiledUserscriptExport("js", "s.ts", "let a: string = 'x';", compile))!.text).toBe('"use strict";\nlet a = \'x\';\n');
    expect(await buildCompiledUserscriptExport("userJs", "s.ts", "let a = 1;", compile)).toBeNull();
  });

  it("flags modules", async () => {
    const out = (await buildCompiledUserscriptExport("userJs", "s.ts", TS_BLOCK + "export const a = 1;\n", compile))!;
    expect(out.looksLikeModule).toBe(true);
    expect(looksLikeModule("const s = 1;\nfoo(import.meta);")).toBe(false);
    expect(looksLikeModule("import x from 'y';\n")).toBe(true);
  });

  it("refuses on a syntax error with the first message", async () => {
    await expect(buildCompiledUserscriptExport("userJs", "s.ts", TS_BLOCK + "const = ;", compile)).rejects.toBeInstanceOf(
      UserscriptCompileError,
    );
  });

  it("leaves the JS path unchanged", () => {
    expect(buildUserscriptExport("userJs", "s.js", TS_SOURCE)!.text).toBe(TS_SOURCE);
  });
});

describe("openProducedInNewTab", () => {
  beforeEach(() => {
    URL.createObjectURL = () => "blob:late";
    URL.revokeObjectURL = () => {};
  });
  afterEach(() => revokePendingTabUrl());

  it("opens blank synchronously, then navigates the tab", async () => {
    const win = { location: { href: "" }, close: vi.fn() } as unknown as Window;
    const open = vi.fn(() => win);
    const p = openProducedInNewTab(async () => "x", open);
    expect(open).toHaveBeenCalledWith("", "_blank");
    expect(await p).toBe(true);
    expect(win.location.href).toBe("blob:late");
  });

  it("reports a blocked popup without producing", async () => {
    const produce = vi.fn(async () => "x");
    expect(await openProducedInNewTab(produce, () => null)).toBe(false);
    expect(produce).not.toHaveBeenCalled();
  });

  it("closes the tab and rethrows when producing fails", async () => {
    const win = { location: { href: "" }, close: vi.fn() } as unknown as Window;
    await expect(openProducedInNewTab(async () => Promise.reject(new Error("bad")), () => win)).rejects.toThrow("bad");
    expect(win.close).toHaveBeenCalled();
  });
});

describe("compiled userscript commands", () => {
  const BLOCK = "// ==UserScript==\n// @name   T\n// ==/UserScript==\n";
  beforeEach(() => {
    downloads.calls = [];
    setCompilerClient({
      transpile: async (files: { path: string; content: string }[], entry: string) =>
        transpileProject(files.map((f) => ({ fileId: "f", ...f })), entry),
    } as unknown as CompilerClient);
  });
  afterEach(() => setCompilerClient(null));

  async function setup(name: string, content: string) {
    const s = createServices();
    await s.workspace.start();
    const file = s.workspace.files.list()[0]!;
    await s.workspace.files.rename(file.id, name);
    s.workspace.files.update(file.id, content);
    s.store.setState((st) => ({ ...st, workspace: { ...st.workspace, openFileIds: [file.id], activeFileId: file.id } }));
    return s;
  }

  it("titles say (compiled) for TS files only, and the export downloads compiled output", async () => {
    const ts = await setup("a.ts", BLOCK + "let x: number = 1;\n");
    expect(ts.commands.titleOf("userscript.exportUserJs")).toBe("Export as .user.js (compiled)");
    expect(ts.commands.titleOf("userscript.openInNewTab")).toBe("Open in New Tab (compiled)");
    expect(ts.commands.titleOf("userscript.copySource")).toBe("Copy Source");
    await ts.commands.execute("userscript.exportUserJs");
    expect(downloads.calls[0]!.name).toBe("a.user.js");
    expect(await downloads.calls[0]!.blob.text()).toBe(BLOCK + '"use strict";\nlet x = 1;\n');
    const js = await setup("a.js", BLOCK + "x");
    expect(js.commands.titleOf("userscript.exportUserJs")).toBe("Export as .user.js");
  });

  it("a syntax error refuses the export with a toast", async () => {
    const { commands, store } = await setup("a.ts", BLOCK + "const = ;");
    await commands.execute("userscript.exportUserJs");
    expect(downloads.calls).toEqual([]);
    expect(store.getState().notifications.items[0]!.level).toBe("error");
  });

  it("an import warns that managers do not load modules", async () => {
    const { commands, store } = await setup("a.ts", BLOCK + "export const a = 1;\n");
    await commands.execute("userscript.exportUserJs");
    expect(downloads.calls).toHaveLength(1);
    expect(store.getState().notifications.items[0]!.level).toBe("warning");
  });
});
