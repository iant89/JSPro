import { notificationActions, workspaceActions, type AppStore } from "../../app/appStore";
import type { FileId } from "../../types/ids";
import type { ChoiceHandler } from "./ChoiceGate";

/** The slice of FileService the tabs need. */
export interface TabFiles {
  get(id: FileId): { name: string } | undefined;
  isDirty(id: FileId): boolean;
  save(id: FileId): Promise<void>;
  revert(id: FileId): Promise<void>;
}

/**
 * Open/activate/close/save for editor tabs. Commands call this; components never do.
 * Closing a tab with unsaved edits asks first and never throws the edits away silently.
 */
export class TabService {
  private readonly closing = new Map<FileId, Promise<boolean>>();

  constructor(
    private readonly store: AppStore,
    private readonly files: TabFiles,
    private readonly choose: ChoiceHandler,
  ) {}

  open(id: FileId): boolean {
    if (this.files.get(id) === undefined) return false;
    workspaceActions.openFile(this.store, id);
    return true;
  }

  activate(id: FileId): boolean {
    if (!this.store.getState().workspace.openFileIds.includes(id)) return false;
    workspaceActions.activate(this.store, id);
    return true;
  }

  /** Activates the tab `step` positions away (wrapping). */
  cycle(step: 1 | -1): void {
    const { openFileIds, activeFileId } = this.store.getState().workspace;
    if (openFileIds.length < 2 || activeFileId === null) return;
    const at = openFileIds.indexOf(activeFileId);
    const next = openFileIds[(at + step + openFileIds.length) % openFileIds.length];
    if (next !== undefined) workspaceActions.activate(this.store, next);
  }

  /** Saves a file. Returns false if it could not be written (the error is reported by the storage layer). */
  async save(id: FileId): Promise<boolean> {
    try {
      await this.files.save(id);
    } catch {
      return false;
    }
    return !this.files.isDirty(id);
  }

  /**
   * Closes a tab. A tab with unsaved edits asks: Save, Don't save, or Cancel.
   * Resolves true when the tab was closed.
   */
  close(id: FileId): Promise<boolean> {
    const pending = this.closing.get(id);
    if (pending !== undefined) return pending;
    const run = this.doClose(id).finally(() => this.closing.delete(id));
    this.closing.set(id, run);
    return run;
  }

  private async doClose(id: FileId): Promise<boolean> {
    if (!this.store.getState().workspace.openFileIds.includes(id)) return false;
    if (this.files.isDirty(id)) {
      const name = this.files.get(id)?.name ?? "this file";
      const answer = await this.choose({
        title: "Unsaved changes",
        message: `${name} has changes that are not saved. Save them before closing?`,
        actions: [
          { id: "discard", label: "Don't save", tone: "danger" },
          { id: "save", label: "Save", tone: "primary" },
        ],
        initialFocus: "save",
      });
      if (answer === "save") {
        if (!(await this.save(id))) {
          notificationActions.push(this.store, "error", `${name} could not be saved, so its tab stays open.`);
          return false;
        }
      } else if (answer === "discard") {
        try {
          await this.files.revert(id);
        } catch {
          notificationActions.push(this.store, "error", `Could not discard the changes to ${name}, so its tab stays open.`);
          return false;
        }
      } else {
        return false;
      }
    }
    workspaceActions.closeFiles(this.store, [id]);
    return true;
  }
}
