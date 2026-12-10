import { asRequestId } from "../../src/types/ids";
import type { VaultReply, VaultRequest } from "../../src/types/protocol/vault";
import type { Kdf } from "../../src/services/vault/kdf";

/** Fast deterministic stand-in so loops stay quick. Real Argon2id is covered separately. */
export const fastKdf: Kdf = {
  async derive(password, salt) {
    const input = new Uint8Array(password.length + salt.length);
    input.set(password);
    input.set(salt, password.length);
    return new Uint8Array(await crypto.subtle.digest("SHA-256", input));
  },
};

export const PW = "correct horse battery staple";
export const PW2 = "another long passphrase 2";
export const FAKE_TOKEN = "ghp_FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE0000";
export const GITHUB = "https://api.github.com";

let n = 0;
export const rid = () => asRequestId(`t${++n}`);

export const req = {
  init: (image: Extract<VaultRequest, { type: "init" }>["image"]): VaultRequest => ({ type: "init", id: rid(), image }),
  create: (password = PW): VaultRequest => ({ type: "create", id: rid(), password }),
  unlock: (password = PW): VaultRequest => ({ type: "unlock", id: rid(), password }),
  add: (secret = FAKE_TOKEN, label = "GitHub", allowedOrigin = GITHUB): VaultRequest => ({
    type: "add", id: rid(), label, kind: "github-token", allowedOrigin, secret,
  }),
};

export function expectState(reply: VaultReply | null): Extract<VaultReply, { type: "state" }> {
  if (reply === null || reply.type !== "state") throw new Error(`expected state, got ${JSON.stringify(reply)}`);
  return reply;
}

export function errorCode(reply: VaultReply | null): string {
  return reply !== null && reply.type === "error" ? reply.code : `not-an-error:${reply?.type}`;
}

/** True when `needle` occurs in any string, or in any byte array (as UTF-8), anywhere inside `value`. */
export function containsText(value: unknown, needle: string): boolean {
  const bytes = new TextEncoder().encode(needle);
  const seen = new Set<unknown>();
  const visit = (v: unknown): boolean => {
    if (typeof v === "string") return v.includes(needle);
    if (v instanceof Uint8Array) return indexOf(v, bytes) >= 0;
    if (typeof v !== "object" || v === null || seen.has(v)) return false;
    seen.add(v);
    return Object.values(v).some(visit);
  };
  return visit(value);
}

function indexOf(hay: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}
