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
}

export function createProjectDialogsSlice(): ProjectDialogsSlice {
  return { dialog: null, newFileOpen: false };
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
} as const;
