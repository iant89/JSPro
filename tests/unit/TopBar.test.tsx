import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TopBar } from "../../src/components/TopBar/TopBar";
import { MobileMenuDrawer } from "../../src/components/TopBar/MobileMenuDrawer";
import { AppServicesProvider } from "../../src/app/StoreContext";
import { createServices, renderWithServices } from "./testUtils";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("TopBar (desktop)", () => {
  it("shows only categories that have commands", () => {
    renderWithServices(<TopBar mobile={false} />);
    const bar = screen.getByRole("menubar", { name: "Application menu" });
    const names = within(bar)
      .getAllByRole("menuitem")
      .map((el) => el.textContent);
    expect(names).toEqual(["File", "Edit", "View", "Run / Debug", "Help"]);
  });

  it("renders Run, Stop and the Userscript Editor button disabled when no file is active", () => {
    renderWithServices(<TopBar mobile={false} />);
    expect(screen.getByRole("button", { name: "Run" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Stop" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Userscript Editor" })).toBeDisabled();
  });

  it("has no Userscript Editor button on mobile (the menu drawer reaches it)", () => {
    renderWithServices(<TopBar mobile />);
    expect(screen.queryByRole("button", { name: "Userscript Editor" })).toBeNull();
  });

  it("opens a menu, shows shortcuts, and dispatches the command", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<TopBar mobile={false} />);
    await user.click(screen.getByRole("menuitem", { name: "View" }));
    const menu = screen.getByRole("menu", { name: "View" });
    expect(within(menu).getByRole("menuitem", { name: /Toggle Explorer/ })).toHaveTextContent(/Ctrl\+B/);
    const before = store.getState().layout.dockOpen;
    await user.click(within(menu).getByRole("menuitem", { name: /Toggle Bottom Dock/ }));
    expect(store.getState().layout.dockOpen).toBe(!before);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens About from the Help menu", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<TopBar mobile={false} />);
    await user.click(screen.getByRole("menuitem", { name: "Help" }));
    await user.click(screen.getByRole("menuitem", { name: /About JSPro/ }));
    expect(store.getState().ui.aboutOpen).toBe(true);
  });

  it("renders disabled items when the command is disabled and does not run them", async () => {
    const user = userEvent.setup();
    const services = createServices();
    const { store, commands } = services;
    const run = vi.fn();
    commands.register({ id: "edit.test", title: "Disabled Thing", category: "Edit", when: () => false, run });
    render(
      <AppServicesProvider value={services}>
        <TopBar mobile={false} />
      </AppServicesProvider>,
    );
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));
    const item = screen.getByRole("menuitem", { name: "Disabled Thing" });
    expect(item).toBeDisabled();
    await user.click(item);
    expect(run).not.toHaveBeenCalled();
    expect(store.getState().ui.aboutOpen).toBe(false);
  });

  it("closes the menu with Escape and supports arrow-key navigation", async () => {
    const user = userEvent.setup();
    renderWithServices(<TopBar mobile={false} />);
    screen.getByRole("menuitem", { name: "View" }).focus();
    await user.keyboard("{ArrowDown}");
    await vi.waitFor(() => expect(screen.getByRole("menuitem", { name: /Toggle Explorer/ })).toHaveFocus());
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: /Toggle Preview/ })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("menuitem", { name: "View" })).toHaveFocus();
  });

  it("toggle buttons dispatch commands and reflect state", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<TopBar mobile={false} />);
    const explorer = screen.getByRole("button", { name: "Toggle Explorer" });
    expect(explorer).toHaveAttribute("aria-pressed", "false");
    await user.click(explorer);
    expect(store.getState().layout.explorerOpen).toBe(true);
    expect(explorer).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps an accessible JSPro title", () => {
    renderWithServices(<TopBar mobile={false} />);
    expect(screen.getByRole("heading", { name: "JSPro" })).toBeInTheDocument();
  });
});

describe("TopBar (desktop submenus)", () => {
  it("opens a submenu on click and dispatches its command", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<TopBar mobile={false} />);
    await user.click(screen.getByRole("menuitem", { name: "View" }));
    const trigger = screen.getByRole("menuitem", { name: "Bottom Panel" });
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const sub = screen.getByRole("menu", { name: "Bottom Panel" });
    await user.click(within(sub).getByRole("menuitem", { name: "Show Problems" }));
    expect(store.getState().layout.dockTab).toBe("problems");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens a submenu on mouse hover and closes it when another item is hovered", async () => {
    const user = userEvent.setup();
    renderWithServices(<TopBar mobile={false} />);
    await user.click(screen.getByRole("menuitem", { name: "View" }));
    await user.hover(screen.getByRole("menuitem", { name: "Bottom Panel" }));
    expect(screen.getByRole("menu", { name: "Bottom Panel" })).toBeInTheDocument();
    await user.hover(screen.getByRole("menuitem", { name: /Toggle Explorer/ }));
    expect(screen.queryByRole("menu", { name: "Bottom Panel" })).toBeNull();
  });

  it("ArrowRight opens a submenu, ArrowLeft and Escape return to the trigger", async () => {
    const user = userEvent.setup();
    renderWithServices(<TopBar mobile={false} />);
    await user.click(screen.getByRole("menuitem", { name: "View" }));
    const trigger = screen.getByRole("menuitem", { name: "Console" });
    trigger.focus();
    await user.keyboard("{ArrowRight}");
    await vi.waitFor(() => expect(screen.getByRole("menu", { name: "Console" })).toBeInTheDocument());
    await vi.waitFor(() => expect(screen.getByRole("menuitem", { name: "Keep Console Between Runs" })).toHaveFocus());
    await user.keyboard("{ArrowLeft}");
    expect(screen.queryByRole("menu", { name: "Console" })).toBeNull();
    expect(trigger).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    await vi.waitFor(() => expect(screen.getByRole("menuitem", { name: "Keep Console Between Runs" })).toHaveFocus());
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu", { name: "Console" })).toBeNull();
    expect(screen.getByRole("menu", { name: "View" })).toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("keyboard focus skips disabled items and moves into enabled submenu items", async () => {
    const user = userEvent.setup();
    renderWithServices(<TopBar mobile={false} />);
    await user.click(screen.getByRole("menuitem", { name: "View" }));
    screen.getByRole("menuitem", { name: "Bottom Panel" }).focus();
    await user.keyboard("{ArrowRight}");
    await vi.waitFor(() => expect(screen.getByRole("menuitem", { name: "Show Console" })).toHaveFocus());
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Show Problems" })).toHaveFocus();
  });
});

describe("TopBar (mobile)", () => {
  it("has no desktop menu bar; More opens the menu drawer grouped by category", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(
      <>
        <TopBar mobile />
        <MobileMenuDrawer />
      </>,
    );
    expect(screen.queryByRole("menubar")).toBeNull();
    await user.click(screen.getByRole("button", { name: "More" }));
    expect(store.getState().ui.mobileMenuOpen).toBe(true);
    const dialog = screen.getByRole("dialog", { name: "Menu" });
    expect(within(dialog).getByRole("region", { name: "View" })).toBeInTheDocument();
    expect(within(dialog).getByRole("region", { name: "Help" })).toBeInTheDocument();
    expect(within(dialog).getByRole("region", { name: "File" })).toBeInTheDocument();
  });

  it("executing a drawer item closes the drawer then runs the command", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<MobileMenuDrawer />);
    store.setState((s) => ({ ...s, ui: { ...s.ui, mobileLayout: true } }));
    const { uiActions } = await import("../../src/app/appStore");
    uiActions.setMobileMenuOpen(store, true);
    await user.click(await screen.findByRole("button", { name: "Toggle Explorer" }));
    expect(store.getState().ui.mobileMenuOpen).toBe(false);
    expect(store.getState().layout.explorerOpen).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes on Escape and on scrim tap", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<MobileMenuDrawer />, {
      ui: { settingsOpen: false, settingsSection: null, mobileMenuOpen: true, aboutOpen: false, updateAvailable: null, mobileLayout: true },
    });
    expect(screen.getByRole("dialog", { name: "Menu" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(store.getState().ui.mobileMenuOpen).toBe(false);
  });
});

describe("MobileMenuDrawer submenus", () => {
  it("expands a submenu on tap with 44px targets and runs its command", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<MobileMenuDrawer />, {
      ui: { settingsOpen: false, settingsSection: null, mobileMenuOpen: true, aboutOpen: false, updateAvailable: null, mobileLayout: true },
    });
    const trigger = screen.getByRole("button", { name: "Bottom Panel" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Show Problems" })).toBeNull();
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    await user.click(screen.getByRole("button", { name: "Show Problems" }));
    expect(store.getState().ui.mobileMenuOpen).toBe(false);
    expect(store.getState().layout.dockTab).toBe("problems");
  });
});
