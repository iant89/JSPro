/**
 * The Vault worker's brain, free of `self`/`postMessage` so it can be tested in-process.
 * `vault.worker.ts` wires it to the message channel; tests run it behind a loopback worker.
 *
 * Responsibilities (see plans/phase6c-plan.md): hold the unlocked keys, validate every stored byte on
 * unlock (header, manifest, every container, manifest-vs-items), seal and open credentials, and do the
 * authenticated `fetch` so a token never leaves this context.
 *
 * What it deliberately does NOT do: touch IndexedDB (it gets the ciphertext in `init` and returns a new
 * image after each change), count failed attempts (the client persists the counter BEFORE sending `unlock`,
 * so closing the tab mid-attempt still counts), or keep timers (the client terminates the worker to lock).
 *
 * Honest limits: the Authorization header is a JS string that cannot be wiped, and while a request runs
 * the plaintext token is in this worker's memory. The secret bytes we decrypt ARE zeroed after use.
 */
import { asRequestId } from "../../types/ids";
import type { VaultFetchReply, VaultReply, VaultRequest } from "../../types/protocol/vault";
import {
  VAULT_MIN_PASSWORD_LENGTH,
  type VaultErrorCode,
  type VaultImage,
  type VaultItemKind,
  type VaultItemMeta,
  type VaultSnapshot,
} from "../../types/vault";
import { argon2idKdf, DEFAULT_KDF_PARAMS, type Kdf, type KdfParams } from "./kdf";
import {
  assertManifestMatches,
  changePassword,
  createVault,
  MAX_LABEL_CHARS,
  MAX_SECRET_BYTES,
  newItemId,
  openItem,
  openManifest,
  sealItem,
  sealManifest,
  unlockVault,
  VaultCryptoError,
  type ManifestItem,
  type VaultManifest,
  type VaultSession,
} from "./vaultCrypto";

/** The only origin each credential kind may ever be sent to. A container naming anything else is tampering. */
export const KIND_ORIGIN: Readonly<Record<VaultItemKind, string>> = { "github-token": "https://api.github.com" };

export const MAX_ITEMS = 20;
export const MAX_REQUEST_BODY_BYTES = 8 * 1024 * 1024;
/** `lastUsedAt` is written back at most this often, so a push does not rewrite the vault on every request. */
export const LAST_USED_WRITE_INTERVAL_MS = 60_000;

const FETCH_METHODS: ReadonlySet<string> = new Set(["GET", "POST", "PATCH", "PUT", "DELETE"]);
/** Request headers a caller may set. Authorization is added here and nowhere else. */
const ALLOWED_REQUEST_HEADERS: ReadonlySet<string> = new Set(["accept", "content-type", "x-github-api-version"]);

export interface VaultEngineDeps {
  /** Defaults to Argon2id. Tests inject a fast stand-in; the KDF floor check still applies in vaultCrypto. */
  kdf?: Kdf;
  /** Defaults to the global `fetch`. */
  fetch?: typeof fetch;
  now?: () => number;
  /** Cost parameters for new vaults and password changes. Defaults to m=64 MiB, t=3, p=1. */
  kdfParams?: KdfParams;
}

/** A failure with a code and a fixed message. Never built from caller-controlled or secret text. */
class EngineError extends Error {
  constructor(
    readonly code: VaultErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const MESSAGES: Record<VaultErrorCode, string> = {
  "wrong-password": "Wrong password.",
  tampered: "The credential vault was damaged or changed outside JSPro.",
  erased: "The credential vault was erased.",
  absent: "There is no credential vault yet.",
  exists: "A credential vault already exists.",
  locked: "The credential vault is locked.",
  "not-found": "That credential is not in the vault.",
  "origin-refused": "That request goes to a site this credential is not allowed to be sent to.",
  "redirect-refused": "GitHub tried to redirect the request to another address, so it was stopped.",
  network: "The request failed. Check your connection and try again.",
  aborted: "The request was cancelled.",
  worker: "The credential vault stopped unexpectedly.",
  "invalid-request": "That request was not valid.",
  conflict: "The credential vault was changed in another tab. Unlock it again.",
};

const fail = (code: VaultErrorCode, message: string = MESSAGES[code]): EngineError => new EngineError(code, message);

const HEX_ID = /^[0-9a-f]{32}$/;

export class VaultEngine {
  private readonly kdf: Kdf;
  private readonly fetchImpl: typeof fetch | undefined;
  private readonly now: () => number;
  private readonly kdfParams: KdfParams;

  /** The stored ciphertext as the worker last saw it. Null = no vault. */
  private image: VaultImage | null = null;
  private session: VaultSession | null = null;
  private manifest: VaultManifest | null = null;
  private records = new Map<string, Uint8Array>();
  private lastUsedWrite = 0;
  private readonly inFlight = new Map<string, AbortController>();
  /** Changes to the image run one at a time so two requests cannot interleave a read-modify-write. */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(deps: VaultEngineDeps = {}) {
    this.kdf = deps.kdf ?? argon2idKdf;
    this.fetchImpl = deps.fetch;
    this.now = deps.now ?? Date.now;
    this.kdfParams = deps.kdfParams ?? DEFAULT_KDF_PARAMS;
  }

  /** Handles one request. Returns null for messages that get no reply (`abort`). Never throws. */
  async handle(req: VaultRequest): Promise<VaultReply | null> {
    const rawId = (req as { id?: unknown } | null)?.id;
    const id = typeof rawId === "string" ? rawId : "";
    const rid = asRequestId(id);
    try {
      return await this.dispatch(req, rid);
    } catch (e) {
      const err = this.toEngineError(e);
      return { type: "error", id: rid, code: err.code, message: err.message };
    }
  }

  private toEngineError(e: unknown): EngineError {
    if (e instanceof EngineError) return e;
    if (e instanceof VaultCryptoError) return fail(e.code === "wrong-password" ? "wrong-password" : "tampered");
    // RangeError from vaultCrypto = unusable argument (empty password, oversized secret, bad id).
    if (e instanceof RangeError) return fail("invalid-request");
    return fail("worker");
  }

  private async dispatch(req: VaultRequest, id: ReturnType<typeof asRequestId>): Promise<VaultReply | null> {
    switch (req?.type) {
      case "init":
        return this.exclusive(() => this.init(req.image, id));
      case "create":
        return this.exclusive(() => this.create(req.password, id));
      case "unlock":
        return this.exclusive(() => this.unlock(req.password, id));
      case "add":
        return this.exclusive(() => this.add(req, id));
      case "replace":
        return this.exclusive(() => this.replace(req.itemId, req.secret, id));
      case "delete":
        return this.exclusive(() => this.remove(req.itemId, id));
      case "changePassword":
        return this.exclusive(() => this.changePasswordOp(req.currentPassword, req.newPassword, id));
      case "fetchWith":
        return this.fetchWith(req, id);
      case "abort":
        this.inFlight.get(req.target)?.abort();
        return null;
      default:
        throw fail("invalid-request");
    }
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(work, work);
    this.chain = run.catch(() => undefined);
    return run;
  }

  // ---- state ----

  private snapshot(): VaultSnapshot {
    if (this.session === null || this.manifest === null) {
      return { status: this.image === null ? "absent" : "locked", attemptsLeft: null, items: [] };
    }
    return { status: "unlocked", attemptsLeft: null, items: this.manifest.items.map(toMeta) };
  }

  private requireUnlocked(): { session: VaultSession; manifest: VaultManifest } {
    if (this.session === null || this.manifest === null) throw fail("locked");
    return { session: this.session, manifest: this.manifest };
  }

  private currentImage(manifestRecord: Uint8Array): VaultImage {
    if (this.image === null) throw fail("absent");
    return {
      header: this.image.header,
      manifest: manifestRecord,
      items: [...this.records].map(([id, record]) => ({ id, record })),
    };
  }

  /** Drops keys and plaintext state. The ciphertext image stays (the client decides about wiping). */
  private dropSession(): void {
    this.session = null;
    this.manifest = null;
    for (const c of this.inFlight.values()) c.abort();
    this.inFlight.clear();
  }

  // ---- lifecycle ----

  private async init(image: VaultImage | null, id: ReturnType<typeof asRequestId>): Promise<VaultReply> {
    this.dropSession();
    this.image = image;
    this.records = new Map();
    for (const item of image?.items ?? []) this.records.set(item.id, item.record);
    // A duplicated id cannot happen through the store (keyed by id); if it did, the manifest check fails.
    return { type: "state", id, snapshot: this.snapshot() };
  }

  private async create(password: string, id: ReturnType<typeof asRequestId>): Promise<VaultReply> {
    if (this.image !== null) throw fail("exists");
    assertPassword(password);
    const { header, session } = await createVault(password, { kdf: this.kdf, params: this.kdfParams });
    const manifest: VaultManifest = { items: [] };
    const manifestRecord = await sealManifest(session, manifest);
    this.session = session;
    this.manifest = manifest;
    this.records = new Map();
    this.image = { header, manifest: manifestRecord, items: [] };
    return { type: "state", id, snapshot: this.snapshot(), image: this.currentImage(manifestRecord) };
  }

  private async unlock(password: string, id: ReturnType<typeof asRequestId>): Promise<VaultReply> {
    if (this.image === null) throw fail("absent");
    if (this.session !== null) throw fail("exists", "The credential vault is already unlocked.");
    const image = this.image;
    if (image.manifest === null) throw fail("tampered");
    const session = await unlockVault(password, image.header, { kdf: this.kdf });
    const manifest = await openManifest(session, image.manifest);
    for (const item of image.items) if (!HEX_ID.test(item.id)) throw fail("tampered");
    assertManifestMatches(manifest, image.items.map((i) => i.id));
    // Open every container: GCM + magic + id binding. The container's own authenticated origin and kind
    // must agree with the manifest and with the allow-list; anything else is tampering.
    for (const entry of manifest.items) {
      const record = this.records.get(entry.id);
      if (record === undefined) throw fail("tampered");
      const opened = await openItem(session, entry.id, record);
      try {
        if (opened.kind !== entry.kind || opened.origin !== entry.origin || opened.origin !== KIND_ORIGIN[opened.kind]) {
          throw fail("tampered");
        }
      } finally {
        opened.secret.fill(0);
      }
    }
    this.session = session;
    this.manifest = manifest;
    return { type: "state", id, snapshot: this.snapshot() };
  }

  // ---- items ----

  private async add(req: Extract<VaultRequest, { type: "add" }>, id: ReturnType<typeof asRequestId>): Promise<VaultReply> {
    const { session, manifest } = this.requireUnlocked();
    const label = typeof req.label === "string" ? req.label.trim() : "";
    if (label.length === 0 || label.length > MAX_LABEL_CHARS) throw fail("invalid-request", "Give the credential a name of up to 100 characters.");
    if (!(req.kind in KIND_ORIGIN)) throw fail("invalid-request");
    if (req.allowedOrigin !== KIND_ORIGIN[req.kind]) throw fail("origin-refused");
    if (manifest.items.length >= MAX_ITEMS) throw fail("invalid-request", "The vault is full. Delete a credential first.");
    const secret = secretBytes(req.secret);
    try {
      const itemId = newItemId();
      const sealed = await sealItem(session, { kind: req.kind, origin: req.allowedOrigin, secret }, itemId);
      const entry: ManifestItem = { id: itemId, label, kind: req.kind, origin: req.allowedOrigin, createdAt: this.now(), lastUsedAt: null };
      return await this.commit(id, { items: [...manifest.items, entry] }, (records) => records.set(itemId, sealed.record));
    } finally {
      secret.fill(0);
    }
  }

  private async replace(itemId: string, secretText: string, id: ReturnType<typeof asRequestId>): Promise<VaultReply> {
    const { session, manifest } = this.requireUnlocked();
    const entry = manifest.items.find((i) => i.id === itemId);
    if (entry === undefined) throw fail("not-found");
    const secret = secretBytes(secretText);
    try {
      const sealed = await sealItem(session, { kind: entry.kind, origin: entry.origin, secret }, itemId);
      return await this.commit(id, { items: manifest.items.map((i) => (i.id === itemId ? { ...i, lastUsedAt: null } : i)) }, (records) =>
        records.set(itemId, sealed.record),
      );
    } finally {
      secret.fill(0);
    }
  }

  private async remove(itemId: string, id: ReturnType<typeof asRequestId>): Promise<VaultReply> {
    const { manifest } = this.requireUnlocked();
    if (!manifest.items.some((i) => i.id === itemId)) throw fail("not-found");
    return this.commit(id, { items: manifest.items.filter((i) => i.id !== itemId) }, (records) => records.delete(itemId));
  }

  /** Seals the new manifest, applies the record change, and returns the new image for the client to save. */
  private async commit(
    id: ReturnType<typeof asRequestId>,
    next: VaultManifest,
    applyRecords: (records: Map<string, Uint8Array>) => void,
  ): Promise<VaultReply> {
    const { session } = this.requireUnlocked();
    const manifestRecord = await sealManifest(session, next);
    applyRecords(this.records);
    this.manifest = next;
    const image = this.currentImage(manifestRecord);
    this.image = image;
    return { type: "state", id, snapshot: this.snapshot(), image };
  }

  private async changePasswordOp(current: string, next: string, id: ReturnType<typeof asRequestId>): Promise<VaultReply> {
    this.requireUnlocked();
    if (this.image === null) throw fail("absent");
    assertPassword(next);
    const header = await changePassword(this.image.header, current, next, { kdf: this.kdf, params: this.kdfParams });
    this.image = { ...this.image, header };
    return { type: "state", id, snapshot: this.snapshot(), image: this.currentImage(this.image.manifest as Uint8Array) };
  }

  // ---- authenticated fetch ----

  private async fetchWith(req: Extract<VaultRequest, { type: "fetchWith" }>, id: ReturnType<typeof asRequestId>): Promise<VaultReply> {
    const { session } = this.requireUnlocked();
    const record = this.records.get(req.itemId);
    if (record === undefined || !HEX_ID.test(req.itemId)) throw fail("not-found");
    if (!FETCH_METHODS.has(req.method)) throw fail("invalid-request");
    if (req.body !== undefined && (req.method === "GET" || typeof req.body !== "string" || req.body.length > MAX_REQUEST_BODY_BYTES)) {
      throw fail("invalid-request");
    }
    let url: URL;
    try {
      url = new URL(req.url);
    } catch {
      throw fail("invalid-request");
    }

    // The container's own authenticated origin decides where the token may go (AAD-bound, so a swapped or
    // edited container fails to open). The hard-coded allow-list per kind backs it up.
    const opened = await openItem(session, req.itemId, record);
    let authorization: string;
    try {
      if (opened.origin !== KIND_ORIGIN[opened.kind] || url.origin !== opened.origin || url.protocol !== "https:" || url.username !== "" || url.password !== "") {
        throw fail("origin-refused");
      }
      authorization = `Bearer ${new TextDecoder().decode(opened.secret)}`;
    } finally {
      opened.secret.fill(0);
    }

    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(req.headers ?? {})) {
      if (ALLOWED_REQUEST_HEADERS.has(name.toLowerCase()) && typeof value === "string") headers[name] = value;
    }
    headers.Authorization = authorization;

    const controller = new AbortController();
    this.inFlight.set(id, controller);
    let response: Response;
    let body: string;
    try {
      const doFetch = this.fetchImpl ?? globalThis.fetch.bind(globalThis);
      response = await doFetch(url.href, {
        method: req.method,
        headers,
        ...(req.body !== undefined ? { body: req.body } : {}),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        mode: "cors",
        cache: "no-store",
        redirect: "manual",
        signal: controller.signal,
      });
      // A redirect could carry the Authorization header to another origin: refuse every one.
      if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
        void response.body?.cancel().catch(() => undefined);
        throw fail("redirect-refused");
      }
      body = await response.text();
    } catch (e) {
      if (e instanceof EngineError) throw e;
      throw controller.signal.aborted ? fail("aborted") : fail("network");
    } finally {
      this.inFlight.delete(id);
    }

    const reply: VaultFetchReply = {
      type: "fetched",
      id,
      status: response.status,
      headers: {
        contentType: response.headers.get("content-type"),
        link: response.headers.get("link"),
        rateLimitLimit: response.headers.get("x-ratelimit-limit"),
        rateLimitRemaining: response.headers.get("x-ratelimit-remaining"),
        rateLimitReset: response.headers.get("x-ratelimit-reset"),
      },
      body,
    };
    const image = await this.touchLastUsed(req.itemId);
    return image === null ? reply : { ...reply, image };
  }

  /** Refreshes `lastUsedAt` at most once per interval. Returns the new image when it changed. */
  private async touchLastUsed(itemId: string): Promise<VaultImage | null> {
    const t = this.now();
    if (this.session === null || this.manifest === null || t - this.lastUsedWrite < LAST_USED_WRITE_INTERVAL_MS) return null;
    this.lastUsedWrite = t;
    return this.exclusive(async () => {
      if (this.session === null || this.manifest === null || !this.manifest.items.some((i) => i.id === itemId)) return null;
      const next: VaultManifest = { items: this.manifest.items.map((i) => (i.id === itemId ? { ...i, lastUsedAt: t } : i)) };
      const record = await sealManifest(this.session, next);
      this.manifest = next;
      this.image = this.currentImage(record);
      return this.image;
    });
  }
}

function toMeta(i: ManifestItem): VaultItemMeta {
  return { id: i.id, label: i.label, kind: i.kind, allowedOrigin: i.origin, createdAt: i.createdAt, lastUsedAt: i.lastUsedAt };
}

function assertPassword(password: unknown): asserts password is string {
  if (typeof password !== "string" || password.length < VAULT_MIN_PASSWORD_LENGTH) {
    throw fail("invalid-request", `Use a password of at least ${VAULT_MIN_PASSWORD_LENGTH} characters.`);
  }
}

/** The pasted token as bytes, trimmed. The caller zeroes the result. */
function secretBytes(text: unknown): Uint8Array {
  if (typeof text !== "string") throw fail("invalid-request");
  const bytes = new TextEncoder().encode(text.trim());
  if (bytes.length === 0 || bytes.length > MAX_SECRET_BYTES) {
    bytes.fill(0);
    throw fail("invalid-request", "Paste the token to store.");
  }
  return bytes;
}
