import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { createAppStore, createInitialState } from "./app/appStore";
import { CommandRegistry, registerCoreCommands } from "./app/commands";
import { registerTransferCommands } from "./app/transferCommands";
import { AppServicesProvider } from "./app/StoreContext";
import { createWorkspaceServices } from "./services/files/workspaceServices";
import { loadLayout, startLayoutPersistence } from "./services/layout/LayoutPersistence";
import { loadSettings, startSettingsPersistence } from "./services/settings/SettingsPersistence";
import "./styles/global.css";

const store = createAppStore({ ...createInitialState(), layout: loadLayout(), settings: loadSettings() });
startLayoutPersistence({ getLayout: () => store.getState().layout, subscribe: store.subscribe });
startSettingsPersistence({ getSettings: () => store.getState().settings, subscribe: store.subscribe });
const commands = new CommandRegistry({ store });
registerCoreCommands(commands);
const workspace = createWorkspaceServices(store);
registerTransferCommands(commands, () => workspace);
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
