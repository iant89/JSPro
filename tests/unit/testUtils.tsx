import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { vi } from "vitest";
import { createAppStore, createInitialState, type AppState } from "../../src/app/appStore";
import { CommandRegistry, registerCoreCommands } from "../../src/app/commands";
import { AppServicesProvider } from "../../src/app/StoreContext";
import { IndexedDBService } from "../../src/services/files/IndexedDBService";
import { createWorkspaceServices } from "../../src/services/files/workspaceServices";

let dbCount = 0;

export function createServices(overrides: Partial<AppState> = {}) {
  const store = createAppStore({ ...createInitialState(), ...overrides });
  const commands = new CommandRegistry({ store });
  registerCoreCommands(commands);
  // Each test gets its own fake-indexeddb database; it opens lazily, so tests that never save pay nothing.
  const workspace = createWorkspaceServices(store, { db: new IndexedDBService({ name: `jspro-ui-${++dbCount}` }) });
  commands.attachWorkspace(workspace);
  return { store, commands, workspace };
}

export function renderWithServices(ui: ReactElement, overrides: Partial<AppState> = {}) {
  const services = createServices(overrides);
  const result = render(<AppServicesProvider value={services}>{ui}</AppServicesProvider>);
  return { ...services, ...result };
}

/** jsdom has no matchMedia. `mobile` decides whether `(max-width: 767px)` matches. */
export function mockMatchMedia(mobile: boolean) {
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: query.includes("max-width") ? mobile : false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
}
