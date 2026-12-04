import { notificationActions, workspaceActions } from "./appStore";
import type { CommandRegistry } from "./commands";
import { buildProjectZip, exportFileBlob, safeDownloadName } from "../services/export/ProjectExporter";
import { downloadBlob } from "../services/export/download";
import type { WorkspaceServices } from "../services/files/workspaceServices";
import { importFiles } from "../services/import/ImportService";
import { pickFiles } from "../services/import/pickFiles";
import { asFileId } from "../types/ids";

/** File menu: Import Files, Export File, Export Project (ZIP). Registered separately from the core commands. */
export function registerTransferCommands(registry: CommandRegistry, getWorkspace: () => WorkspaceServices): void {
  registry.register({
    id: "file.importFiles",
    title: "Import Files",
    category: "File",
    when: ({ store }) => store.getState().workspace.activeProjectId !== null,
    // Not async before pickFiles(): the picker must open inside the user's gesture.
    run: ({ store }) => {
      const ws = getWorkspace();
      const projectId = ws.files.activeProjectId;
      if (projectId === null) return;
      return pickFiles().then(async (picked) => {
        if (picked.length === 0) return;
        try {
          const result = await importFiles(ws.files, projectId, picked);
          if (result.createdIds.length > 0) {
            const ids = result.createdIds.map(asFileId);
            workspaceActions.openFiles(store, ids);
            workspaceActions.activate(store, ids[0]!);
            const renamed = result.imported.filter((f) => f.name !== f.originalName);
            const n = result.imported.length;
            notificationActions.push(
              store,
              "info",
              `Imported ${n} file${n === 1 ? "" : "s"}.` +
                (renamed.length > 0
                  ? ` Renamed to avoid overwriting: ${renamed.map((f) => `${f.originalName} → ${f.name}`).join(", ")}.`
                  : ""),
            );
          }
          for (const s of result.skipped) notificationActions.push(store, "warning", `Skipped ${s.name}: ${s.reason}.`);
        } catch (error) {
          // Storage failures were already reported by IndexedDBService.
          if (!(error instanceof Error) || error.name !== "IndexedDBError") {
            notificationActions.push(store, "error", error instanceof Error ? error.message : "Import failed.");
          }
        }
      });
    },
  });

  registry.register({
    id: "file.exportFile",
    title: "Export File",
    category: "File",
    when: ({ store }) => store.getState().workspace.activeFileId !== null,
    run: ({ store }) => {
      const id = store.getState().workspace.activeFileId;
      const file = id === null ? undefined : getWorkspace().files.get(id);
      if (file === undefined) return;
      downloadBlob(file.name, exportFileBlob(file.name, file.content));
    },
  });

  registry.register({
    id: "file.exportProjectZip",
    title: "Export Project (ZIP)",
    category: "File",
    when: ({ store }) => store.getState().workspace.activeProjectId !== null,
    run: async ({ store }) => {
      const ws = getWorkspace();
      const projectId = ws.files.activeProjectId;
      const project = projectId === null ? undefined : ws.projects.get(projectId);
      if (project === undefined) return;
      try {
        const blob = await buildProjectZip(ws.files.nodesOf(project.id));
        downloadBlob(`${safeDownloadName(project.name, "project")}.zip`, blob);
      } catch {
        notificationActions.push(store, "error", "Could not create the ZIP file.");
      }
    },
  });
}
