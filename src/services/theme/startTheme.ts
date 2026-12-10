import type { AppStore } from "../../app/appStore";
import { ThemeService } from "./ThemeService";

/** Starts the theme service. Dispose with `service.dispose()`. */
export function startTheme(store: AppStore): { service: ThemeService } {
  const service = new ThemeService({ store });
  service.start();
  return { service };
}
