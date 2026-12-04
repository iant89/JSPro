import { createContext, useContext, type ReactNode } from "react";
import type { AppStore } from "./appStore";
import type { WorkspaceServices } from "../services/files/workspaceServices";
import type { CommandRegistry } from "./commands";

export interface AppServices {
  store: AppStore;
  commands: CommandRegistry;
  /** Projects, files and storage (IndexedDB-backed). */
  workspace: WorkspaceServices;
}

const AppServicesContext = createContext<AppServices | null>(null);

export function AppServicesProvider({ value, children }: { value: AppServices; children: ReactNode }) {
  return <AppServicesContext.Provider value={value}>{children}</AppServicesContext.Provider>;
}

export function useAppServices(): AppServices {
  const value = useContext(AppServicesContext);
  if (value === null) throw new Error("useAppServices must be used inside <AppServicesProvider>");
  return value;
}
