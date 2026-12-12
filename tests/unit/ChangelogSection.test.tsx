import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ChangelogSection } from "../../src/components/Dialogs/ChangelogSection";
import type { Changelog } from "../../src/types/changelog";

const sample: Changelog = {
  schema: 1,
  entries: [
    {
      date: "2026-12-12",
      pr: 7,
      commit: "abc1234",
      title: "Sample",
      changes: [
        { type: "added", text: "New thing." },
        { type: "removed", text: "Old thing." },
      ],
    },
  ],
};

describe("ChangelogSection", () => {
  it("shows a status while loading, then entries with text type labels", async () => {
    render(<ChangelogSection load={() => Promise.resolve(sample)} />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading changelog");
    expect(await screen.findByRole("heading", { name: "Sample" })).toBeInTheDocument();
    expect(screen.getByText("Added")).toBeInTheDocument();
    expect(screen.getByText("Removed")).toBeInTheDocument();
    expect(screen.getByText(/PR #7 · abc1234/)).toBeInTheDocument();
  });

  it("reports a failed load and retries", async () => {
    const user = userEvent.setup();
    const load = vi.fn<() => Promise<Changelog>>().mockRejectedValueOnce(new Error("chunk")).mockResolvedValue(sample);
    render(<ChangelogSection load={load} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be loaded");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Sample" })).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });
});
