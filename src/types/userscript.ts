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

/** One line between the `==UserScript==` markers, in source order. */
export type MetadataLine =
  | { kind: "directive"; key: string; value: string; raw: string }
  | { kind: "other"; raw: string };

export type LineEnding = "\n" | "\r\n" | "\r";

export interface UserscriptMetadata {
  /** Directive lines only, in source order, including unknown ones. */
  directives: UserscriptDirective[];
  /** Every line strictly between the markers (directives and other lines). */
  lines: MetadataLine[];
  /**
   * String offsets of the block in the source: `blockStart` is the first char
   * of the opening line (after a BOM), `blockEnd` the end of the closing line,
   * excluding its line ending.
   */
  blockStart: number;
  blockEnd: number;
  /** 0-based inclusive line numbers of the opening and closing marker lines. */
  startLine: number;
  endLine: number;
  /** Line ending following the opening line; used for lines the serializer adds. */
  lineEnding: LineEnding;
}

/** Why a source has a metadata marker but no usable block. */
export interface MetadataProblem {
  error: "unterminated";
  /** 0-based line of the opening marker. */
  line: number;
}
