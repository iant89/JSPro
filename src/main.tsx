import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { createAppStore } from "./app/appStore";
import { bootstrapPreferences } from "./app/bootstrapPreferences";
import { CommandRegistry, registerCoreCommands } from "./app/commands";
import { AppServicesProvider } from "./app/StoreContext";
import { FailoverStore } from "./services/files/FailoverStore";
import { IndexedDBService } from "./services/files/IndexedDBService";
import { createWorkspaceServices } from "./services/files/workspaceServices";
import { startLayoutPersistence } from "./services/layout/LayoutPersistence";
import { startSettingsPersistence } from "./services/settings/SettingsPersistence";
import "./styles/global.css";

async function start() {
  // Falls back to an in-memory store (with a visible banner) if IndexedDB is unavailable.
  const db = new FailoverStore(new IndexedDBService());
  const store = createAppStore();
  // Services first: they wire storage errors to notifications, so a blocked or failing open is
  // visible from the first render.
  const workspace = createWorkspaceServices(store, { db });
  // Settings and layout live in IndexedDB; wait for them briefly so there is no flash of defaults,
  // but never long enough to leave a blank page if storage is stuck.
  await bootstrapPreferences(store, db);
  startLayoutPersistence({ getLayout: () => store.getState().layout, subscribe: store.subscribe }, db);
  startSettingsPersistence({ getSettings: () => store.getState().settings, subscribe: store.subscribe }, db);
  const commands = new CommandRegistry({ store, workspace });
  registerCoreCommands(commands);
  void workspace.start();

  const rootElement = document.getElementById("root");
  if (rootElement === null) throw new Error("Missing #root element");

  createRoot(rootElement).render(
    <StrictMode>
      <AppServicesProvider value={{ store, commands, workspace }}>
        <App />
      </AppServicesProvider>
    </StrictMode>,
  );
}

void start();
