/**
 * Byte <-> text conversion for source files. Files are stored as JS strings, so a file round-trips
 * byte for byte exactly when it is valid UTF-8. Anything else is refused rather than silently
 * altered (no replacement characters). A leading BOM and all line endings (CRLF, CR, LF) are kept.
 */

export class NotUtf8Error extends Error {
  constructor() {
    super("not valid UTF-8");
    this.name = "NotUtf8Error";
  }
}

const encoder = new TextEncoder();

/** Strict UTF-8 decode. Keeps a BOM (as U+FEFF) and every line ending. Throws `NotUtf8Error`. */
export function decodeSource(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new NotUtf8Error();
  }
}

export function encodeSource(text: string): Uint8Array {
  return encoder.encode(text);
}
