import { act, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusBar, statusLabel } from "../../src/components/StatusBar/StatusBar";
import { renderWithServices } from "./testUtils";

describe("StatusBar", () => {
  it("shows Ready for Idle and does not invent cursor or language info", () => {
    renderWithServices(<StatusBar />);
    const bar = screen.getByRole("contentinfo");
    expect(bar).toHaveTextContent("Ready");
    expect(bar.textContent).not.toMatch(/Ln|Col|TypeScript|UTF/);
  });

  it("follows execution.status", () => {
    const { store } = renderWithServices(<StatusBar />);
    act(() => store.setState((s) => ({ ...s, execution: { ...s.execution, status: "Running" } })));
    expect(screen.getByRole("status")).toHaveTextContent("Running");
    expect(statusLabel("Idle")).toBe("Ready");
  });
});

describe("StatusBar run details", () => {
  it("shows entry, stopped, duration, an error and a live worker, never more than was recorded", () => {
    const { store } = renderWithServices(<StatusBar />);
    act(() =>
      store.setState((s) => ({
        ...s,
        execution: {
          status: "Completed",
          entryPath: "main.ts",
          stopped: true,
          lastDurationMs: 1500,
          workerActive: false,
          error: { kind: "exception", name: "RangeError", message: "kaboom" },
        },
      })),
    );
    expect(screen.getByRole("status")).toHaveTextContent("Completed · main.ts · stopped · 1.50 s");
    expect(screen.getByText("RangeError: kaboom")).toBeInTheDocument();
    act(() => store.setState((s) => ({ ...s, execution: { ...s.execution, stopped: false, workerActive: true, error: null } })));
    expect(screen.getByRole("status")).toHaveTextContent("worker still running");
  });
});
