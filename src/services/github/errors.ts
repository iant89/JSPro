export type GitHubErrorKind =
  | "not-found"
  | "unauthorized"
  | "forbidden"
  | "rate-limited"
  | "network"
  | "aborted"
  | "truncated"
  | "too-large"
  | "empty";

/** Typed failure from the GitHub import service. Messages are plain words and never contain a token or a URL. */
export class GitHubError extends Error {
  readonly kind: GitHubErrorKind;
  /** Epoch ms when a rate limit resets, when GitHub said. */
  readonly resetAt?: number;
  constructor(kind: GitHubErrorKind, message: string, options: { resetAt?: number } = {}) {
    super(message);
    this.name = "GitHubError";
    this.kind = kind;
    if (options.resetAt !== undefined) this.resetAt = options.resetAt;
  }
}

export function formatResetTime(resetAt: number): string {
  return new Date(resetAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export const SUBFOLDER_HINT = "Choose a subfolder to import instead.";
