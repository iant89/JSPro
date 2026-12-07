import { useStoreSelector } from "../../hooks/useStoreSelector";
import { NewProjectDialog } from "./NewProjectDialog";
import { ProjectSwitcher } from "./ProjectSwitcher";

/** Lazy chunk entry: renders whichever of the wizard and the switcher is open. */
export default function ProjectDialogs() {
  const kind = useStoreSelector((s) => s.projectDialogs.dialog);
  if (kind === "new-project") return <NewProjectDialog />;
  if (kind === "switcher") return <ProjectSwitcher />;
  return null;
}
