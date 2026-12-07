import type { FileId } from "../../types/ids";
import type { Store } from "../createStore";

/** Which project-level dialog is open. Only one at a time; null = none. */
export type ProjectDialogKind = "new-project" | "switcher" | "github-import";

/**
 * Project-level dialog state (P6B-01). Named `projectDialogs` because `projects` already
 * holds the project list and active-project nodes.
 */
export interface ProjectDialogsSlice {
  dialog: ProjectDialogKind | null;
  /** New File template chooser is open (P6B-05 mounts it). */
  newFileOpen: boolean;
  /** Folder the New File chooser creates into; null = project root. Only meaningful while open. */
  newFileParentId: FileId | null;
}

export function createProjectDialogsSlice(): ProjectDialogsSlice {
  return { dialog: null, newFileOpen: false, newFileParentId: null };
}

type HasProjectDialogs = { projectDialogs: ProjectDialogsSlice };

export const projectDialogActions = {
  /** Opens one project dialog, replacing any other that is open. */
  openDialog: <S extends HasProjectDialogs>(store: Store<S>, kind: ProjectDialogKind): void =>
    store.setState((s) =>
      s.projectDialogs.dialog === kind ? s : { ...s, projectDialogs: { ...s.projectDialogs, dialog: kind } },
    ),
  /** Closes whichever project dialog is open. */
  closeDialog: <S extends HasProjectDialogs>(store: Store<S>): void =>
    store.setState((s) =>
      s.projectDialogs.dialog === null ? s : { ...s, projectDialogs: { ...s.projectDialogs, dialog: null } },
    ),
  /** Opens the New File chooser for a parent folder (null = project root). */
  openNewFile: <S extends HasProjectDialogs>(store: Store<S>, parentId: FileId | null): void =>
    store.setState((s) => ({ ...s, projectDialogs: { ...s.projectDialogs, newFileOpen: true, newFileParentId: parentId } })),
  closeNewFile: <S extends HasProjectDialogs>(store: Store<S>): void =>
    store.setState((s) =>
      s.projectDialogs.newFileOpen ? { ...s, projectDialogs: { ...s.projectDialogs, newFileOpen: false, newFileParentId: null } } : s,
    ),
} as const;
