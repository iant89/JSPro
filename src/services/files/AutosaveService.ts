import type { FileId } from "../../types/ids";
import type { AppSettings } from "../../types/settings";
import type { FileServiceEvent } from "./FileService";

/** The slice of FileService autosave needs. */
export interface AutosaveFiles {
  subscribe(listener: (event: FileServiceEvent) => void): () => void;
  dirtyIds(): FileId[];
  saveDirty(): Promise<void>;
}

export interface AutosaveOptions {
  files: AutosaveFiles;
  getSettings: () => Pick<AppSettings, "autosaveEnabled" | "autosaveDebounceMs">;
  /** Notified when settings change, so a disabled setting cancels a pending save. */
  subscribeSettings: (listener: () => void) => () => void;
  /** False for a backend that cannot keep data (in-memory fallback): autosave then does nothing. */
  isPersistent: () => boolean;
}

/**
 * Debounced autosave. Each edit restarts a timer of `autosaveDebounceMs`; when the user pauses
 * that long, every dirty file is written once. Nothing is written per keystroke. The setting and
 * the interval are read when the timer is set, so changes apply to the next edit. When saving
 * fails the files stay dirty (the storage layer already told the user) and the next edit retries.
 * Save-on-hide and the unload guard live in `workspaceServices`; they are independent of this setting.
 */
export class AutosaveService {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly disposers: Array<() => void> = [];

  constructor(private readonly options: AutosaveOptions) {
    this.disposers.push(
      options.files.subscribe((event) => {
        if (event.type === "edit") this.schedule();
      }),
      options.subscribeSettings(() => {
        const s = this.options.getSettings();
        if (!s.autosaveEnabled) this.cancel();
        else if (this.timer === null && this.options.files.dirtyIds().length > 0) this.schedule();
      }),
    );
  }

  /** True while a save is waiting for the user to pause. */
  get pending(): boolean {
    return this.timer !== null;
  }

  private schedule(): void {
    this.cancel();
    const { autosaveEnabled, autosaveDebounceMs } = this.options.getSettings();
    if (!autosaveEnabled || !this.options.isPersistent()) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.options.files.dirtyIds().length > 0) this.options.files.saveDirty().catch(() => undefined);
    }, autosaveDebounceMs);
  }

  private cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  dispose(): void {
    this.cancel();
    for (const d of this.disposers.splice(0)) d();
  }
}
