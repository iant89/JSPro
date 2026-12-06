import type { AppStore } from "../../app/appStore";
import type { FileService } from "../files/FileService";
import { snapshotProjectFiles } from "../files/projectSnapshot";
import bridgeSource from "./previewBridge.ts?iife-text";
import { PreviewService, type PreviewCompiler } from "./PreviewService";

export interface PreviewHandle {
  service: PreviewService;
  dispose(): void;
}

/**
 * Connects the Preview panel and project edits to PreviewService. Nothing renders while the panel
 * is closed. Opening it renders once; edits then refresh it (debounced) when auto-refresh is on.
 */
export function startPreview(store: AppStore, files: FileService, compiler: PreviewCompiler): PreviewHandle {
  const service = new PreviewService({ store, compiler, getFiles: () => snapshotProjectFiles(files), bridgeSource });
  let open = store.getState().layout.previewOpen;
  let autoRefresh = store.getState().settings.previewAutoRefresh;
  if (open) void service.refresh();

  const unwatch = store.subscribe(() => {
    const state = store.getState();
    const nowOpen = state.layout.previewOpen;
    if (nowOpen !== open) {
      open = nowOpen;
      if (open) void service.refresh();
      else service.close();
      return;
    }
    const nowAuto = state.settings.previewAutoRefresh;
    if (nowAuto !== autoRefresh) {
      autoRefresh = nowAuto;
      if (open && nowAuto && state.preview.stale) void service.refresh();
    }
  });
  const unsubscribeFiles = files.subscribe((event) => {
    if (event.type === "edit" || event.type === "structure" || event.type === "deleted") service.filesChanged();
  });
  return {
    service,
    dispose() {
      unwatch();
      unsubscribeFiles();
      service.dispose();
    },
  };
}
