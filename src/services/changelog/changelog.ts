import type { Changelog, ChangelogChange, ChangelogEntry, ChangeType } from "../../types/changelog";

const CHANGE_TYPES: readonly ChangeType[] = ["added", "changed", "removed"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HASH = /^[0-9a-f]{7,40}$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseChange(raw: unknown, where: string): ChangelogChange {
  if (!isObject(raw)) throw new Error(`${where}: change must be an object`);
  const { type, text } = raw;
  if (typeof type !== "string" || !(CHANGE_TYPES as readonly string[]).includes(type)) {
    throw new Error(`${where}: unknown change type`);
  }
  if (typeof text !== "string" || text.trim() === "") throw new Error(`${where}: change text is empty`);
  return { type: type as ChangeType, text };
}

function parseEntry(raw: unknown, index: number): ChangelogEntry {
  const where = `entries[${index}]`;
  if (!isObject(raw)) throw new Error(`${where} must be an object`);
  const { date, pr, commit, title, changes } = raw;
  if (typeof date !== "string" || !DATE.test(date)) throw new Error(`${where}: bad date`);
  if (typeof commit !== "string" || !HASH.test(commit)) throw new Error(`${where}: bad commit hash`);
  if (typeof title !== "string" || title.trim() === "") throw new Error(`${where}: missing title`);
  if (pr !== undefined && (typeof pr !== "number" || !Number.isInteger(pr) || pr < 1)) {
    throw new Error(`${where}: bad pr number`);
  }
  if (!Array.isArray(changes) || changes.length === 0) throw new Error(`${where}: needs at least one change`);
  return {
    date,
    commit,
    title,
    ...(pr === undefined ? {} : { pr }),
    changes: changes.map((c, i) => parseChange(c, `${where}.changes[${i}]`)),
  };
}

/** Validates untrusted JSON (the file is bundled, but a bad edit must fail loudly, not render garbage). */
export function parseChangelog(raw: unknown): Changelog {
  if (!isObject(raw) || raw["schema"] !== 1 || !Array.isArray(raw["entries"])) {
    throw new Error("Changelog must be { schema: 1, entries: [...] }");
  }
  return { schema: 1, entries: raw["entries"].map(parseEntry) };
}

/** The JSON is its own lazy chunk, so it never counts toward the entry bundle. */
export async function loadChangelog(): Promise<Changelog> {
  const module = await import("../../data/changelog.json");
  return parseChangelog(module.default);
}
