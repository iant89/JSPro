import type { DiagnosticCategory } from "../../types/diagnostics";

/**
 * Stable identity for a diagnostic (ARCHITECTURE section 7). Pure and free of `typescript`, so the
 * main thread and the Timeline service can reuse it.
 *
 * Hash of category + code + file ID + normalized message + normalized text of the enclosing
 * statement + a coarse location bucket. The start offset is deliberately not an input, and line
 * numbers only enter through the bucket, so typing above a problem does not change its identity
 * unless it shifts the problem into another bucket.
 */

export const LINE_BUCKET_SIZE = 20;
const ENCLOSING_TEXT_LIMIT = 200;

export interface FingerprintInput {
  category: DiagnosticCategory;
  code?: string;
  fileId: string;
  message: string;
  /** Source text of the innermost statement or declaration containing the diagnostic. */
  enclosingText: string;
  /** 1-based start line. */
  startLine: number;
}

export function normalizeText(text: string, limit = ENCLOSING_TEXT_LIMIT): string {
  return text.replace(/\s+/g, " ").trim().slice(0, limit);
}

export function lineBucket(startLine: number): number {
  return Math.floor(Math.max(0, startLine - 1) / LINE_BUCKET_SIZE);
}

/** cyrb53: small, fast, 53-bit non-cryptographic hash. */
function cyrb53(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

export function diagnosticFingerprint(input: FingerprintInput): string {
  return hashParts(input, String(lineBucket(input.startLine)));
}

/**
 * Same inputs as `diagnosticFingerprint` but without the line bucket, so a problem that only moved
 * to another bucket keeps its value. The Timeline service uses it to report `location-changed`.
 */
export function looseDiagnosticFingerprint(input: FingerprintInput): string {
  return hashParts(input, null);
}

function hashParts(input: FingerprintInput, bucket: string | null): string {
  const parts = [
    input.category,
    input.code ?? "",
    input.fileId,
    normalizeText(input.message, 500),
    normalizeText(input.enclosingText),
  ];
  if (bucket !== null) parts.push(bucket);
  return cyrb53(parts.join("\u0000"));
}
