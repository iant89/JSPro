import { notificationActions, settingsActions } from "./appStore";
import type { CommandRegistry } from "./commands";
import { FileServiceError } from "../services/files/FileService";
import { PREVIEW_HTML_PATH } from "../services/preview/PreviewService";

/** What "Create index.html" writes: it links the project's main script and stylesheet when they exist. */
export function indexHtmlTemplate(paths: readonly string[]): string {
  const script = ["main.ts", "main.js", "main.mjs", "main.tsx", "main.jsx"].find((p) => paths.includes(p));
  const style = ["style.css", "styles.css"].find((p) => paths.includes(p));
  return [
    "<!doctype html>",
    '<html lang="en">',
    "  <head>",
    '    <meta charset="utf-8" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1" />',
    "    <title>Preview</title>",
    ...(style !== undefined ? [`    <link rel="stylesheet" href="${style}" />`] : []),
    "  </head>",
    "  <body>",
    '    <div id="app"></div>',
    ...(script !== undefined ? [`    <script type="module" src="${script}"></script>`] : []),
    "  </body>",
    "</html>",
    "",
  ].join("\n");
}

/** Preview panel commands. Each has a tap path in the panel header or the "no index.html" state. */
export function registerPreviewCommands(registry: CommandRegistry): void {
  registry.register({
    id: "preview.refresh",
    title: "Refresh Preview",
    category: "View",
    when: ({ store, preview }) => preview !== undefined && store.getState().layout.previewOpen,
    run: async ({ preview }) => {
      await preview?.refresh();
    },
  });
  registry.register({
    id: "preview.toggleAutoRefresh",
    title: "Auto-Refresh Preview",
    category: "View",
    run: ({ store }) =>
      settingsActions.patch(store, { previewAutoRefresh: !store.getState().settings.previewAutoRefresh }),
  });
  registry.register({
    id: "preview.createIndex",
    title: `Create ${PREVIEW_HTML_PATH}`,
    category: "File",
    hidden: true,
    when: ({ workspace }) => workspace?.files.activeProjectId != null,
    run: async ({ store, workspace, preview }) => {
      const files = workspace?.files;
      const projectId = files?.activeProjectId ?? null;
      if (files === undefined || projectId === null) return;
      try {
        const paths = files.nodesOf(projectId).flatMap((n) => (n.kind === "file" ? [files.pathOf(n.id) ?? n.name] : []));
        const node = await files.createFile(projectId, null, PREVIEW_HTML_PATH, indexHtmlTemplate(paths));
        workspace?.tabs.open(node.id);
        await preview?.refresh();
      } catch (error) {
        notificationActions.push(
          store,
          "error",
          error instanceof FileServiceError ? error.message : `Could not create ${PREVIEW_HTML_PATH}.`,
        );
      }
    },
  });
}
