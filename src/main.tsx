import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { createAppStore } from "./app/appStore";
import { CommandRegistry, registerCoreCommands } from "./app/commands";
import { AppServicesProvider } from "./app/StoreContext";
import "./styles/global.css";

const store = createAppStore();
const commands = new CommandRegistry({ store });
registerCoreCommands(commands);

const rootElement = document.getElementById("root");
if (rootElement === null) throw new Error("Missing #root element");

createRoot(rootElement).render(
  <StrictMode>
    <AppServicesProvider value={{ store, commands }}>
      <App />
    </AppServicesProvider>
  </StrictMode>,
);
