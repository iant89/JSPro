import styles from "../../src/components/BottomDock/BottomDock.module.css";
import { act, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { BottomDock, clampDockHeight } from "../../src/components/BottomDock/BottomDock";
import { renderWithServices } from "./testUtils";

describe("BottomDock", () => {
  it("renders five tabs with tab semantics and one selected panel", () => {
    renderWithServices(<BottomDock availableHeight={800} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Console", "Problems", "Statements", "Debugger", "Timeline"]);
    expect(screen.getByRole("tablist")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Console" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Console");
  });

  it("switches tabs by click and by arrow keys, via commands", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<BottomDock availableHeight={800} />);
    await user.click(screen.getByRole("tab", { name: "Statements" }));
    expect(store.getState().layout.dockTab).toBe("statements");
    expect(screen.getByRole("tabpanel")).toHaveTextContent(/Open a file to see its statements/);
    screen.getByRole("tab", { name: "Statements" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(store.getState().layout.dockTab).toBe("debugger");
    expect(screen.getByRole("tab", { name: "Debugger" })).toHaveFocus();
    await user.keyboard("{End}");
    expect(store.getState().layout.dockTab).toBe("timeline");
    await user.keyboard("{ArrowRight}");
    expect(store.getState().layout.dockTab).toBe("console");
    await user.keyboard("{ArrowLeft}");
    expect(store.getState().layout.dockTab).toBe("timeline");
  });

  it("keeps the tab bar visible when collapsed and expands on toggle or tab click", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<BottomDock availableHeight={800} />);
    await user.click(screen.getByRole("button", { name: "Collapse bottom dock" }));
    expect(store.getState().layout.dockOpen).toBe(false);
    expect(screen.getAllByRole("tab")).toHaveLength(5);
    expect(screen.queryByRole("tabpanel")).toBeNull();
    expect(screen.queryByRole("separator")).toBeNull();
    await user.click(screen.getByRole("tab", { name: "Problems" }));
    expect(store.getState().layout).toMatchObject({ dockOpen: true, dockTab: "problems" });
    await user.click(screen.getByRole("button", { name: "Collapse bottom dock" }));
    await user.click(screen.getByRole("button", { name: "Expand bottom dock" }));
    expect(store.getState().layout.dockOpen).toBe(true);
  });

  it("tab strip is a horizontal-only pan container, not a generic scroll container", () => {
    renderWithServices(<BottomDock availableHeight={800} />);
    const strip = screen.getByRole("tablist");
    expect(styles.tabs).toBeDefined();
    expect(strip.className).toContain(styles.tabs ?? "");
    expect(strip).not.toHaveAttribute("data-scroll-container");
  });

  it("renders badges only when count > 0", () => {
    renderWithServices(
      <BottomDock
        availableHeight={800}
        badges={{ problems: { count: 3, severity: "error" }, console: { count: 0, severity: "error" } }}
      />,
    );
    expect(screen.getByRole("img", { name: "Problems: 3 errors" })).toBeInTheDocument();
    expect(screen.getAllByRole("img")).toHaveLength(1);
  });

  it("shows no badges by default", () => {
    renderWithServices(<BottomDock availableHeight={800} />);
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("resizes with the keyboard and with pointer drags, clamped", () => {
    const { store } = renderWithServices(<BottomDock availableHeight={600} />);
    const handle = screen.getByRole("separator", { name: "Resize bottom dock" });
    expect(handle).toHaveAttribute("aria-valuemax", "420");
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(store.getState().layout.dockHeight).toBe(216);
    fireEvent.keyDown(handle, { key: "End" });
    expect(store.getState().layout.dockHeight).toBe(420);
    fireEvent.keyDown(handle, { key: "Home" });
    expect(store.getState().layout.dockHeight).toBe(120);

    handle.setPointerCapture = () => {};
    handle.releasePointerCapture = () => {};
    handle.hasPointerCapture = () => false;
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientY: 500 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 450 });
    expect(store.getState().layout.dockHeight).toBe(170);
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 0 });
    expect(store.getState().layout.dockHeight).toBe(420);
    act(() => {
      fireEvent.pointerUp(handle, { pointerId: 1 });
    });
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 480 });
    expect(store.getState().layout.dockHeight).toBe(420);
  });

  it("clampDockHeight bounds to 120px and 70% of available height", () => {
    expect(clampDockHeight(50, 1000)).toBe(120);
    expect(clampDockHeight(900, 1000)).toBe(700);
    expect(clampDockHeight(300, 1000)).toBe(300);
    expect(clampDockHeight(300, 100)).toBe(120);
  });
});
