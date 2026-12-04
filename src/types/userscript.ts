/** A single `// @key value` line in a userscript metadata block. */
export interface UserscriptDirective {
  key: string;
  value: string;
  /** Exact original line, used to preserve formatting on round-trip. */
  raw: string;
}

export const KNOWN_USERSCRIPT_KEYS = [
  "name",
  "namespace",
  "version",
  "description",
  "match",
  "include",
  "exclude",
  "grant",
  "run-at",
  "require",
  "resource",
] as const;
export type KnownUserscriptKey = (typeof KNOWN_USERSCRIPT_KEYS)[number];

export interface UserscriptMetadata {
  /** All directives in source order, including unknown ones. */
  directives: UserscriptDirective[];
  /** Offsets of the `==UserScript==` ... `==/UserScript==` block in the source. */
  blockStart: number;
  blockEnd: number;
}
