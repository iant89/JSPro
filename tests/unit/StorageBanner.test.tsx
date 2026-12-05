import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { storageActions } from "../../src/app/appStore";
import { StorageBanner } from "../../src/components/StorageBanner/StorageBanner";
import { renderWithServices } from "./testUtils";

describe("StorageBanner", () => {
  it("renders nothing while storage works", () => {
    renderWithServices(<StorageBanner />);
    expect(screen.queryByTestId("storage-banner")).toBeNull();
  });

  it("explains that work won't be saved and offers the ZIP export in memory mode", () => {
    const { store, commands } = renderWithServices(<StorageBanner />);
    act(() => storageActions.setMode(store, "memory"));
    const banner = screen.getByRole("status");
    expect(banner.textContent).toMatch(/won.t be saved/i);
    const execute = vi.spyOn(commands, "execute").mockResolvedValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Export Project (ZIP)" }));
    expect(execute).toHaveBeenCalledWith("file.exportProjectZip");
  });
});
