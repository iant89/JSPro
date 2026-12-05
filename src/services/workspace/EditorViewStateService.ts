import type { FileId } from "../../types/ids";
import type { EditorViewSnapshot } from "../../types/project";

/** The slice of the store the view states need. */
export interface ViewStateStorage {
  getEditorState(fileId: FileId): Promise<EditorViewSnapshot | undefined>;
  putEditorState(snapshot: EditorViewSnapshot): Promise<void>;
}

export const VIEW_STATE_DEBOUNCE_MS = 500;

/**
 * Per-file cursor and scroll position. The editor records snapshots as the user moves;
 * they are written debounced (and on hide) and read back on restore. The undo history is not saved.
 */
export class EditorViewStateService {
  private readonly snapshots = new Map<FileId, EditorViewSnapshot>();
  private readonly pending = new Set<FileId>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly storage: ViewStateStorage,
    private readonly debounceMs: number = VIEW_STATE_DEBOUNCE_MS,
  ) {}

  get(id: FileId): EditorViewSnapshot | undefined {
    return this.snapshots.get(id);
  }

  /** Loads saved snapshots for these files. Never throws (failures are reported by the storage layer). */
  async load(ids: readonly FileId[]): Promise<void> {
    await Promise.all(
      ids.map(async (id) => {
        try {
          const s = await this.storage.getEditorState(id);
          if (s !== undefined && !this.snapshots.has(id)) this.snapshots.set(id, s);
        } catch {
          /* the file just opens at the top */
        }
      }),
    );
  }

  record(snapshot: EditorViewSnapshot): void {
    const prev = this.snapshots.get(snapshot.fileId);
    if (
      prev !== undefined &&
      prev.selectionAnchor === snapshot.selectionAnchor &&
      prev.selectionHead === snapshot.selectionHead &&
      prev.scrollTop === snapshot.scrollTop
    ) {
      return;
    }
    this.snapshots.set(snapshot.fileId, snapshot);
    this.pending.add(snapshot.fileId);
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.debounceMs);
  }

  /** Drops state of deleted files so a late write cannot bring the row back. */
  forget(ids: readonly FileId[]): void {
    for (const id of ids) {
      this.snapshots.delete(id);
      this.pending.delete(id);
    }
  }

  async flush(): Promise<void> {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const ids = [...this.pending];
    this.pending.clear();
    await Promise.all(
      ids.map(async (id) => {
        const s = this.snapshots.get(id);
        if (s === undefined) return;
        try {
          await this.storage.putEditorState(s);
        } catch {
          /* reported by the storage layer; view state is best effort */
        }
      }),
    );
  }

  dispose(): void {
    void this.flush();
  }
}
