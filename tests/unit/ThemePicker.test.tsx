import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { uiActions } from "../../src/app/appStore";
import { SettingsDialog } from "../../src/components/Settings/SettingsDialog";
import { renderWithServices } from "./testUtils";

function setup() {
  const view = renderWithServices(<SettingsDialog />);
  act(() => uiActions.setSettingsOpen(view.store, true));
  return view;
}

describe("Theme picker", () => {
  it("lists the three themes and Match system, with the saved one checked", () => {
    setup();
    const group = screen.getByRole("radiogroup", { name: "Theme" });
    expect(group).toBeInTheDocument();
    expect(screen.getAllByRole("radio").filter((r) => r.getAttribute("data-testid")?.startsWith("theme-")).map((r) => r.textContent?.split(".")[0])).toHaveLength(4);
    expect(screen.getByRole("radio", { name: /Dark Graphite/ })).toBeChecked();
    for (const name of [/Light/, /High Contrast/, /Match system/]) expect(screen.getByRole("radio", { name })).toBeInTheDocument();
  });

  it("choosing a card patches settings.theme", async () => {
    const user = userEvent.setup();
    const { store } = setup();
    await user.click(screen.getByRole("radio", { name: /^Light/ }));
    expect(store.getState().settings.theme).toBe("light");
    expect(screen.getByRole("radio", { name: /^Light/ })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: /High Contrast/ }));
    expect(store.getState().settings.theme).toBe("high-contrast");
    await user.click(screen.getByRole("radio", { name: /Match system/ }));
    expect(store.getState().settings.theme).toBe("system");
  });

  it("arrow keys move the selection and focus, with a single tab stop", async () => {
    const user = userEvent.setup();
    const { store } = setup();
    const dark = screen.getByRole("radio", { name: /Dark Graphite/ });
    expect(dark).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("radio", { name: /^Light/ })).toHaveAttribute("tabindex", "-1");
    dark.focus();
    await user.keyboard("{ArrowRight}");
    expect(store.getState().settings.theme).toBe("light");
    expect(screen.getByRole("radio", { name: /^Light/ })).toHaveFocus();
    await user.keyboard("{End}");
    expect(store.getState().settings.theme).toBe("system");
    await user.keyboard("{ArrowRight}");
    expect(store.getState().settings.theme).toBe("dark-graphite");
  });
});
