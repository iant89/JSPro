import { SUPPORTED_EXTENSIONS } from "../../types/project";

export type NameProblem = "empty" | "too-long" | "invalid-characters" | "reserved" | "unsupported-extension";

const MAX_NAME_LENGTH = 255;
// eslint-disable-next-line no-control-regex
const INVALID_CHARS = /[\\/\u0000-\u001f\u007f]/;

/** Key used to compare sibling names. Case-insensitive so `A.js` and `a.js` cannot coexist (zip/iOS safe). */
export function nameKey(name: string): string {
  return name.toLowerCase();
}

export function hasSupportedExtension(name: string): boolean {
  const lower = name.toLowerCase();
  return SUPPORTED_EXTENSIONS.some((ext) => lower.length > ext.length && lower.endsWith(ext));
}

/** Returns the first problem with a file or folder name, or null when it is acceptable. */
export function checkName(name: string, kind: "file" | "folder"): NameProblem | null {
  if (name.length === 0 || name.trim().length === 0) return "empty";
  if (name.length > MAX_NAME_LENGTH) return "too-long";
  if (INVALID_CHARS.test(name)) return "invalid-characters";
  if (name === "." || name === "..") return "reserved";
  if (name !== name.trim() || name.endsWith(".")) return "invalid-characters";
  if (kind === "file" && !hasSupportedExtension(name)) return "unsupported-extension";
  return null;
}

export const NAME_PROBLEM_MESSAGES: Record<NameProblem, string> = {
  empty: "Enter a name.",
  "too-long": "That name is too long.",
  "invalid-characters": "Names cannot contain slashes or control characters, or start or end with spaces or end with a dot.",
  reserved: "That name is reserved.",
  "unsupported-extension": `Files must end in ${SUPPORTED_EXTENSIONS.join(", ")}.`,
};
