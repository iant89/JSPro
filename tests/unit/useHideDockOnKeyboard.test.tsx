import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { layoutActions, executionActions } from "../../src/app/appStore";
import { createServices } from "./testUtils";
import { DOCK_ROOT_ATTRIBUTE, useHideDockOnKeyboard } from "../../src/hooks/useHideDockOnKeyboard";

afterEach(() => {
  document.body.replaceChildren();
});

function field(inDock: boolean, tag: "input" | "textarea" = "textarea"): HTMLElement {
  const host = document.createElement("div");
  if (inDock) host.setAttribute(DOCK_ROOT_ATTRIBUTE, "");
  const el = document.createElement(tag);
  host.append(el);
  document.body.append(host);
  return el;
}

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 5)); });

async function setup(mobile = true, inset = 0) {
  const { store } = createServices();
  const hook = renderHook(({ m, i }) => useHideDockOnKeyboard(store, m, i), { initialProps: { m: mobile, i: inset } });
  await tick();
  return { ...hook, store };
}

describe("useHideDockOnKeyboard", () => {
  it("hides when the keyboard is up and an editor field is focused, and restores on close", async () => {
    const { result, rerender } = await setup();
    const ed = field(false);
    ed.focus();
    await tick();
    expect(result.current).toBe(false); // focused but no keyboard inset yet
    rerender({ m: true, i: 300 });
    expect(result.current).toBe(true);
    rerender({ m: true, i: 0 });
    expect(result.current).toBe(false);
  });

  it("ignores small insets (browser chrome) and the desktop layout", async () => {
    const { result, rerender } = await setup();
    field(false).focus();
    await tick();
    rerender({ m: true, i: 80 });
    expect(result.current).toBe(false);
    rerender({ m: false, i: 300 });
    expect(result.current).toBe(false);
  });

  it("does not hide without an editable element focused", async () => {
    const { result, rerender } = await setup(true, 300);
    expect(result.current).toBe(false);
    const btn = document.createElement("button");
    document.body.append(btn);
    btn.focus();
    await tick();
    rerender({ m: true, i: 301 });
    expect(result.current).toBe(false);
  });

  it("keeps the dock when focus is inside the dock", async () => {
    const { result } = await setup(true, 300);
    field(true, "input").focus();
    await tick();
    expect(result.current).toBe(false);
  });

  it("follows focus between the editor and a dock field without flicker states", async () => {
    const { result } = await setup(true, 300);
    const ed = field(false);
    const dockInput = field(true, "input");
    ed.focus();
    await tick();
    expect(result.current).toBe(true);
    dockInput.focus();
    await tick();
    expect(result.current).toBe(false);
    ed.focus();
    await tick();
    expect(result.current).toBe(true);
    ed.blur();
    await tick();
    expect(result.current).toBe(false);
  });

  it("blurs the editor so the dock returns when a dock tab is requested while hidden", async () => {
    const { result, store } = await setup(true, 300);
    const ed = field(false);
    ed.focus();
    await tick();
    expect(result.current).toBe(true);
    act(() => layoutActions.showDockTab(store, "problems"));
    await tick();
    expect(document.activeElement).not.toBe(ed);
    expect(result.current).toBe(false);
  });

  it("blurs the editor when a run starts while hidden", async () => {
    const { result, store } = await setup(true, 300);
    const ed = field(false);
    ed.focus();
    await tick();
    act(() => executionActions.setStatus(store, "Starting"));
    await tick();
    expect(document.activeElement).not.toBe(ed);
    expect(result.current).toBe(false);
  });

  it("leaves focus alone for unrelated store changes while hidden", async () => {
    const { result, store } = await setup(true, 300);
    const ed = field(false);
    ed.focus();
    await tick();
    act(() => layoutActions.patch(store, { dockHeight: 200 }));
    await tick();
    expect(document.activeElement).toBe(ed);
    expect(result.current).toBe(true);
  });
});
