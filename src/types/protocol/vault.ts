import type { VaultErrorCode, VaultImage, VaultSnapshot, VaultItemKind } from "../vault";
import type { ProtocolMessage } from "./common";

/**
 * Main thread <-> Vault worker. The worker is the only place that holds keys or plaintext secrets.
 * Rules: every message has `type` and `id`; no reply carries a secret, key or password;
 * the only path a token takes is into `fetchWith`, which sends it to its allowed origin and returns the response.
 * The worker has no IndexedDB access: it receives the stored ciphertext in `init` and returns a new `image`
 * after every change, which the client saves before it reports success.
 * Lock = the client terminates the worker, so there is no lock or wipe message.
 */

/* Requests (main thread -> worker) */

/** First message after the worker starts: the stored ciphertext, or null when no vault exists. */
export interface VaultInitRequest extends ProtocolMessage<"init"> {
  image: VaultImage | null;
}

export interface VaultCreateRequest extends ProtocolMessage<"create"> {
  password: string;
}

export interface VaultUnlockRequest extends ProtocolMessage<"unlock"> {
  password: string;
}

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

export type VaultFetchMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export interface VaultFetchRequest extends ProtocolMessage<"fetchWith"> {
  itemId: string;
  url: string;
  method: VaultFetchMethod;
  /** Only accept, content-type and x-github-api-version are used; anything else (Authorization included) is dropped. */
  headers?: Record<string, string>;
  /** Body serialized by the caller. Never contains a credential. */
  body?: string;
}

/** Cancels an in-flight `fetchWith`. The worker sends no reply to it. */
export interface VaultAbortRequest extends ProtocolMessage<"abort"> {
  target: string;
}

export type VaultRequest =
  | VaultInitRequest
  | VaultCreateRequest
  | VaultUnlockRequest
  | VaultAddRequest
  | VaultReplaceRequest
  | VaultDeleteRequest
  | VaultChangePasswordRequest
  | VaultFetchRequest
  | VaultAbortRequest;

/* Replies (worker -> main thread) */

/** Snapshot after a state-changing request (or on init). `attemptsLeft` is filled in by the client, which owns the counter. */
export interface VaultStateReply extends ProtocolMessage<"state"> {
  snapshot: VaultSnapshot;
  /** Present when the stored ciphertext changed: the client must save it before it reports success. */
  image?: VaultImage;
}

export interface VaultErrorReply extends ProtocolMessage<"error"> {
  code: VaultErrorCode;
  /** Fixed text written by the worker. Never contains a password, secret or key. */
  message: string;
}

/** Response of `fetchWith`. Only allow-listed headers are returned; the request's Authorization is never echoed. */
export interface VaultFetchReply extends ProtocolMessage<"fetched"> {
  status: number;
  headers: {
    contentType: string | null;
    link: string | null;
    rateLimitLimit: string | null;
    rateLimitRemaining: string | null;
    rateLimitReset: string | null;
  };
  body: string;
  /** Present when `lastUsedAt` was refreshed (at most about once a minute): the client saves it quietly. */
  image?: VaultImage;
}

export type VaultReply = VaultStateReply | VaultErrorReply | VaultFetchReply;
