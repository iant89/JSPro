export interface ParsedRepoInput {
  owner: string;
  repo: string;
  /** Path segments after `/tree/` (ref, possibly containing slashes, then an optional subfolder). Empty when none. */
  treeSegments: string[];
}

export interface RefCandidate {
  ref: string;
  subdir: string;
}

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
export const MAX_REF_TRIES = 5;

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/**
 * Accepts `owner/repo`, `https://github.com/owner/repo`, `…/repo.git`, `…/tree/<ref>` and
 * `…/tree/<ref>/<path>`. Returns null for anything else.
 */
export function parseRepoInput(input: string): ParsedRepoInput | null {
  let text = input.trim();
  if (text === "") return null;
  let segments: string[];
  const url = /^(?:https?:\/\/)?(?:www\.)?github\.com\/(.*)$/i.exec(text);
  if (url !== null) {
    text = url[1]!.split(/[?#]/)[0]!;
    segments = text.split("/").filter((s) => s !== "");
  } else if (/^[^/\s]+\/[^/\s]+$/.test(text)) {
    segments = text.split("/");
  } else {
    return null;
  }
  if (segments.length < 2) return null;
  const owner = decode(segments[0]!);
  let repo = decode(segments[1]!);
  if (owner === null || repo === null) return null;
  if (repo.endsWith(".git")) repo = repo.slice(0, -4);
  if (!OWNER.test(owner) || !REPO.test(repo) || repo === "." || repo === "..") return null;
  const rest = segments.slice(2);
  if (rest.length === 0) return { owner, repo, treeSegments: [] };
  if (rest[0] !== "tree" || rest.length < 2) return null;
  const tree: string[] = [];
  for (const s of rest.slice(1)) {
    const d = decode(s);
    if (d === null || d === "") return null;
    tree.push(d);
  }
  return { owner, repo, treeSegments: tree };
}

/** Possible (ref, subfolder) splits of a `/tree/…` URL, longest ref first, at most five. */
export function refCandidates(parsed: ParsedRepoInput): RefCandidate[] {
  const out: RefCandidate[] = [];
  const segs = parsed.treeSegments;
  for (let n = segs.length; n >= 1 && out.length < MAX_REF_TRIES; n--) {
    out.push({ ref: segs.slice(0, n).join("/"), subdir: segs.slice(n).join("/") });
  }
  return out;
}
