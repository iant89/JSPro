export type ChangeType = "added" | "changed" | "removed";

export interface ChangelogChange {
  readonly type: ChangeType;
  /** One or two lines, written for users. */
  readonly text: string;
}

export interface ChangelogEntry {
  /** ISO date (YYYY-MM-DD) the change reached main. */
  readonly date: string;
  /** Pull request number, when the change came through one. */
  readonly pr?: number;
  /** Short git hash of the merge or commit on main. */
  readonly commit: string;
  readonly title: string;
  readonly changes: readonly ChangelogChange[];
}

export interface Changelog {
  readonly schema: 1;
  /** Newest first. */
  readonly entries: readonly ChangelogEntry[];
}
