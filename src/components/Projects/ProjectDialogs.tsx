import { useStoreSelector } from "../../hooks/useStoreSelector";
import { NewProjectDialog } from "./NewProjectDialog";
import { GitHubImportDialog } from "../GitHubImport/GitHubImportDialog";
import { ProjectSwitcher } from "./ProjectSwitcher";

/** Lazy chunk entry: renders whichever of the wizard, the switcher and the GitHub import dialog is open. */
export default function ProjectDialogs() {
  const kind = useStoreSelector((s) => s.projectDialogs.dialog);
  if (kind === "new-project") return <NewProjectDialog />;
  if (kind === "switcher") return <ProjectSwitcher />;
  if (kind === "github-import") return <GitHubImportDialog />;
  return null;
}
