import type { VaultAutoLockMinutes, VaultErrorCode, VaultItemKind, VaultSnapshot } from "../vault";
import type { ProtocolMessage } from "./common";

/**
 * Main thread <-> Vault worker. The worker is the only place that holds keys or plaintext secrets.
 * Rules: every message has `type` and `id`; no reply carries a secret, key or password;
 * the only path a token takes is into `fetchWith`, which sends it to an allowed origin and returns the response.
 */

/* Requests (main thread -> worker) */

export interface VaultInitRequest extends ProtocolMessage<"init"> {
  attemptLimit: number;
  autoLockMinutes: VaultAutoLockMinutes;
}

export interface VaultCreateRequest extends ProtocolMessage<"create"> {
  password: string;
  attemptLimit: number;
  autoLockMinutes: VaultAutoLockMinutes;
}

export interface VaultUnlockRequest extends ProtocolMessage<"unlock"> {
  password: string;
}

export type VaultLockRequest = ProtocolMessage<"lock">;

export interface VaultAddRequest extends ProtocolMessage<"add"> {
  label: string;
  kind: VaultItemKind;
  allowedOrigin: string;
  /** Plaintext secret, sent once from the entry field. The worker encrypts it and keeps no copy in clear. */
  secret: string;
}

export interface VaultReplaceRequest extends ProtocolMessage<"replace"> {
  itemId: string;
  secret: string;
}

export interface VaultDeleteRequest extends ProtocolMessage<"delete"> {
  itemId: string;
}

export interface VaultChangePasswordRequest extends ProtocolMessage<"changePassword"> {
  currentPassword: string;
  newPassword: string;
}

export interface VaultFetchRequest extends ProtocolMessage<"fetchWith"> {
  itemId: string;
  url: string;
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  /** JSON body serialized by the caller. Never contains a credential. */
  body?: string;
}

export type VaultWipeRequest = ProtocolMessage<"wipe">;

export type VaultRequest =
  | VaultInitRequest
  | VaultCreateRequest
  | VaultUnlockRequest
  | VaultLockRequest
  | VaultAddRequest
  | VaultReplaceRequest
  | VaultDeleteRequest
  | VaultChangePasswordRequest
  | VaultFetchRequest
  | VaultWipeRequest;

/* Replies (worker -> main thread) */

/** Snapshot after a state-changing request (or on init). */
export interface VaultStateReply extends ProtocolMessage<"state"> {
  snapshot: VaultSnapshot;
}

export interface VaultErrorReply extends ProtocolMessage<"error"> {
  code: VaultErrorCode;
  message: string;
  /** Present after a failed unlock. */
  attemptsLeft?: number;
  /** Present when the failure erased the vault. The snapshot is then `absent`. */
  snapshot?: VaultSnapshot;
}

/** Response of `fetchWith`. Only allow-listed headers are returned; the request's Authorization is never echoed. */
export interface VaultFetchReply extends ProtocolMessage<"fetched"> {
  status: number;
  headers: {
    contentType: string | null;
    link: string | null;
    rateLimitRemaining: string | null;
    rateLimitReset: string | null;
  };
  body: string;
}

export type VaultReply = VaultStateReply | VaultErrorReply | VaultFetchReply;
