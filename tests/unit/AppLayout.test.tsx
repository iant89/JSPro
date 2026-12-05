import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/app/App";
import { uiActions } from "../../src/app/appStore";
import { mockMatchMedia, renderWithServices } from "./testUtils";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AppLayout desktop", () => {
  it("renders the regions with honest placeholders and no fake file items", async () => {
    mockMatchMedia(false);
    const user = userEvent.setup();
    const { workspace } = renderWithServices(<App />);
    await act(() => workspace.start());
    const editor = screen.getByRole("main", { name: "Editor" });
    await user.click(await within(editor).findByRole("button", { name: "main.ts" }));
    expect(await within(editor).findByRole("tab", { name: "main.ts", selected: true })).toBeInTheDocument();
    expect(await within(editor).findByTestId("code-editor")).toBeInTheDocument();
    expect(screen.getByRole("contentinfo", { name: "Status bar" })).toHaveTextContent("Ready");
    expect(screen.getByRole("button", { name: "Open Preview" })).toBeInTheDocument();
    expect(screen.getByRole("tablist", { name: "Bottom dock tabs" })).toBeInTheDocument();
  });

  it("shows the explorer sidebar and resizes it within 180-480", async () => {
    mockMatchMedia(false);
    const user = userEvent.setup();
    const { store } = renderWithServices(<App />);
    expect(screen.queryByRole("complementary", { name: "Explorer sidebar" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Toggle Explorer" }));
    const sidebar = screen.getByRole("complementary", { name: "Explorer sidebar" });
    expect(within(sidebar).getByText("EXPLORER")).toBeInTheDocument();
    expect(within(sidebar).getByRole("button", { name: "New File" })).toBeInTheDocument();
    const handle = screen.getByRole("separator", { name: "Resize Explorer" });
    handle.focus();
    await user.keyboard("{Home}");
    expect(store.getState().layout.explorerWidth).toBe(180);
    await user.keyboard("{End}");
    expect(store.getState().layout.explorerWidth).toBe(480);
    await user.click(screen.getByRole("button", { name: "Close Explorer" }));
    expect(store.getState().layout.explorerOpen).toBe(false);
  });

  it("expands the preview from the PREVIEW handle and collapses from its header", async () => {
    mockMatchMedia(false);
    const user = userEvent.setup();
    const { store } = renderWithServices(<App />);
    await user.click(screen.getByRole("button", { name: "Open Preview" }));
    expect(store.getState().layout.previewOpen).toBe(true);
    const preview = screen.getByRole("complementary", { name: "Preview sidebar" });
    expect(within(preview).getByText("PREVIEW")).toBeInTheDocument();
    expect(within(preview).getByRole("button", { name: "Refresh preview" })).toBeInTheDocument();
    expect(within(preview).getByRole("button", { name: "Auto-refresh" })).toBeInTheDocument();
    const handle = screen.getByRole("separator", { name: "Resize Preview" });
    handle.focus();
    await user.keyboard("{End}");
    expect(store.getState().layout.previewWidth).toBe(900);
    await user.click(within(preview).getByRole("button", { name: "Close Preview" }));
    expect(screen.getByRole("button", { name: "Open Preview" })).toBeInTheDocument();
  });

  it("executes registry shortcuts via the global keybinding handler", async () => {
    mockMatchMedia(false);
    const user = userEvent.setup();
    const { store } = renderWithServices(<App />);
    await user.keyboard("{Control>}j{/Control}");
    expect(store.getState().layout.dockOpen).toBe(false);
    await user.keyboard("{Control>}b{/Control}");
    expect(store.getState().layout.explorerOpen).toBe(true);
  });
});

describe("AppLayout mobile", () => {
  it("uses slide-over drawers, one at a time, closed by scrim or Escape", async () => {
    mockMatchMedia(true);
    const user = userEvent.setup();
    const { store } = renderWithServices(<App />);
    expect(store.getState().ui.mobileLayout).toBe(true);
    expect(screen.queryByRole("menubar")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Toggle Explorer" }));
    expect(screen.getByRole("dialog", { name: "Explorer" })).toBeInTheDocument();

    await user.click(screen.getByTestId("drawer-scrim"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(store.getState().layout.explorerOpen).toBe(false);

    await user.click(screen.getByRole("button", { name: "Toggle Preview Panel" }));
    expect(screen.getByRole("dialog", { name: "Preview" })).toBeInTheDocument();
    // Opening another via command closes it.
    act(() => {
      void 0;
    });
    await user.keyboard("{Control>}b{/Control}");
    expect(screen.queryByRole("dialog", { name: "Preview" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Explorer" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("returns focus to the opener when a drawer closes", async () => {
    mockMatchMedia(true);
    const user = userEvent.setup();
    renderWithServices(<App />);
    const opener = screen.getByRole("button", { name: "Toggle Explorer" });
    await user.click(opener);
    await user.keyboard("{Escape}");
    expect(opener).toHaveFocus();
  });

  it("opens the menu drawer from More and About from it, closing with Escape", async () => {
    mockMatchMedia(true);
    const user = userEvent.setup();
    const { store } = renderWithServices(<App />);
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("button", { name: "About JSPro" }));
    expect(store.getState().ui.mobileMenuOpen).toBe(false);
    const dialog = screen.getByRole("dialog", { name: /About JSPro/ });
    expect(within(dialog).getByText(/Version 0\.1\.0/)).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(store.getState().ui.aboutOpen).toBe(false);
  });

  it("closes drawers when entering the mobile layout", () => {
    mockMatchMedia(true);
    const { store } = renderWithServices(<App />, {
      layout: { ...uiLayout(), explorerOpen: true },
    });
    expect(store.getState().layout.explorerOpen).toBe(false);
    void uiActions;
  });
});

function uiLayout() {
  return renderlessDefaults();
}
function renderlessDefaults() {
  return {
    explorerOpen: false,
    explorerWidth: 240,
    previewOpen: false,
    previewWidth: 380,
    dockOpen: true,
    dockHeight: 200,
    dockTab: "console" as const,
  };
}
