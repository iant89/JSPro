import type { Store } from "../createStore";

/** Commit & Push dialog state. The dialog itself is a lazy chunk (added in P6C-07). */
export interface GitSlice {
  pushDialogOpen: boolean;
}

export function createGitSlice(): GitSlice {
  return { pushDialogOpen: false };
}

type HasGit = { git: GitSlice };

export const gitActions = {
  setPushDialogOpen: <S extends HasGit>(store: Store<S>, open: boolean): void =>
    store.setState((s) => (s.git.pushDialogOpen === open ? s : { ...s, git: { ...s.git, pushDialogOpen: open } })),
} as const;
