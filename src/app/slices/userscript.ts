import type { FileId } from "../../types/ids";
import type { Store } from "../createStore";

/** Userscript editor state. The editor is opened for the active file; `targetFileId` is the file it edits. */
export interface UserscriptSlice {
  editorOpen: boolean;
  /** The file the Userscript Editor works on, or null when closed. */
  targetFileId: FileId | null;
}

export function createUserscriptSlice(): UserscriptSlice {
  return { editorOpen: false, targetFileId: null };
}

type HasUserscript = { userscript: UserscriptSlice };

export const userscriptActions = {
  /** Opens the Userscript Editor for one file. */
  open: <S extends HasUserscript>(store: Store<S>, fileId: FileId): void =>
    store.setState((s) =>
      s.userscript.editorOpen && s.userscript.targetFileId === fileId
        ? s
        : { ...s, userscript: { editorOpen: true, targetFileId: fileId } },
    ),
  /** Closes the Userscript Editor and forgets its target file. */
  close: <S extends HasUserscript>(store: Store<S>): void =>
    store.setState((s) =>
      !s.userscript.editorOpen && s.userscript.targetFileId === null
        ? s
        : { ...s, userscript: { editorOpen: false, targetFileId: null } },
    ),
} as const;
