/**
 * Credential vault types shared by the store, the Vault worker and its client.
 * Secrets are never part of these types: replies and store state carry metadata only.
 */

/** `absent` = no vault exists; `locked` = exists, keys not in memory; `unlocked` = worker holds keys. */
export type VaultStatus = "absent" | "locked" | "unlocked";

/** Only GitHub tokens are stored in 6C (see plans/phase6c-plan.md). The field is generic for later kinds. */
export type VaultItemKind = "github-token";

/** Metadata for one stored credential. Its label is encrypted at rest and only known after unlock. */
export interface VaultItemMeta {
  id: string;
  label: string;
  kind: VaultItemKind;
  /** Origin the secret may be sent to, e.g. "https://api.github.com". Requests to other origins are refused. */
  allowedOrigin: string;
  createdAt: number;
  lastUsedAt: number | null;
}

/** Everything the UI may show about the vault. Contains no key material and no secrets. */
export interface VaultSnapshot {
  status: VaultStatus;
  /** Failed unlock attempts left before the vault is erased, or null when not applicable. */
  attemptsLeft: number | null;
  items: VaultItemMeta[];
}

export const VAULT_ATTEMPT_LIMIT_RANGE = { min: 3, max: 10 } as const;
export const VAULT_AUTO_LOCK_MINUTES_OPTIONS = [5, 15, 30, 60] as const;
export type VaultAutoLockMinutes = (typeof VAULT_AUTO_LOCK_MINUTES_OPTIONS)[number];

export const VAULT_MIN_PASSWORD_LENGTH = 12;

/** Reasons a vault operation failed. Messages for users are written by the caller, never from secret data. */
export type VaultErrorCode =
  | "wrong-password"
  | "tampered"
  | "erased"
  | "absent"
  | "exists"
  | "locked"
  | "not-found"
  | "origin-refused"
  | "redirect-refused"
  | "network"
  | "invalid-request";
