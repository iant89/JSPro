import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AboutDialog } from "../../src/components/Dialogs/AboutDialog";
import { uiActions } from "../../src/app/appStore";
import { act } from "react";
import { renderWithServices } from "./testUtils";

describe("AboutDialog", () => {
  it("renders nothing while closed", () => {
    renderWithServices(<AboutDialog />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens via the help.about command, focuses Close, closes on Escape and restores focus", async () => {
    const user = userEvent.setup();
    const { store, commands } = renderWithServices(
      <>
        <button type="button">opener</button>
        <AboutDialog />
      </>,
    );
    const opener = screen.getByRole("button", { name: "opener" });
    opener.focus();
    await act(async () => {
      await commands.execute("help.about");
    });
    const dialog = screen.getByRole("dialog", { name: "About JSPro" });
    expect(dialog).toHaveTextContent("Version 0.1.0");
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(store.getState().ui.aboutOpen).toBe(false);
    expect(opener).toHaveFocus();
  });

  it("lists the changelog, newest first, in a labelled focusable region", async () => {
    const { store } = renderWithServices(<AboutDialog />);
    act(() => uiActions.setAboutOpen(store, true));
    const region = await screen.findByRole("region", { name: "Changelog" });
    expect(region).toHaveAttribute("tabindex", "0");
    const entries = within(region).getAllByRole("listitem").filter((li) => li.querySelector("h4"));
    expect(entries.length).toBeGreaterThan(50);
    expect(within(entries[0]!).getAllByText(/^(Added|Changed|Removed)$/).length).toBeGreaterThan(0);
    expect(within(region).getByRole("heading", { name: "Project foundation" })).toBeInTheDocument();
  });

  it("closes with the Close button", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<AboutDialog />);
    act(() => uiActions.setAboutOpen(store, true));
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
