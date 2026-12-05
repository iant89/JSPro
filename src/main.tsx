import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { createAppStore, createInitialState } from "./app/appStore";
import { CommandRegistry, registerCoreCommands } from "./app/commands";
import { AppServicesProvider } from "./app/StoreContext";
import { FailoverStore } from "./services/files/FailoverStore";
import { IndexedDBService } from "./services/files/IndexedDBService";
import { createWorkspaceServices } from "./services/files/workspaceServices";
import { loadLayout, startLayoutPersistence } from "./services/layout/LayoutPersistence";
import { loadSettings, startSettingsPersistence } from "./services/settings/SettingsPersistence";
import "./styles/global.css";

async function start() {
  // Settings and layout live in IndexedDB, so they load before the first render (no flash of defaults).
  // Falls back to an in-memory store (with a visible banner) if IndexedDB is unavailable.
  const db = new FailoverStore(new IndexedDBService());
  await db.open().catch(() => undefined); // other failures surface through workspace.start()
  const [settings, layout] = await Promise.all([loadSettings(db), loadLayout(db)]);
  const store = createAppStore({ ...createInitialState(), layout, settings });
  startLayoutPersistence({ getLayout: () => store.getState().layout, subscribe: store.subscribe }, db);
  startSettingsPersistence({ getSettings: () => store.getState().settings, subscribe: store.subscribe }, db);
  const workspace = createWorkspaceServices(store, { db });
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
