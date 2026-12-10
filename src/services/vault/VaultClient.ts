/**
 * Main-thread side of the credential vault. Talks to the Vault worker over the typed protocol, saves the
 * ciphertext it returns through the persistence store, counts failed attempts, wipes, and auto-locks.
 *
 * What lives here and why:
 * - The failed-attempt counter. It is saved BEFORE the unlock request is sent (increment, persist, then
 *   verify), so closing the tab mid-attempt still counts. It is mirrored in localStorage and the higher
 *   value wins. Honest limit: rolling the whole IndexedDB back to an older copy is only caught when the
 *   mirror is higher, and clearing both resets the counter. The wipe only stops guessing inside the app;
 *   offline guessing is limited by the password and the Argon2id cost.
 * - Wiping (limit reached, tampering): the store is cleared and the worker terminated.
 * - Lock = terminate the worker, which drops every key. Auto-lock is a timer here, reset by vault use and
 *   by user activity.
 *
 * Nothing here ever holds a token or a key. Passwords and pasted tokens pass through to the worker once
 * and are not kept.
 */
import { asRequestId, type RequestId } from "../../types/ids";
import type { VaultFetchMethod, VaultReply, VaultRequest } from "../../types/protocol/vault";
import {
  VAULT_ATTEMPT_LIMIT_RANGE,
  VAULT_AUTO_LOCK_MINUTES_OPTIONS,
  type VaultAutoLockMinutes,
  type VaultErrorCode,
  type VaultImage,
  type VaultItemKind,
  type VaultSnapshot,
  type VaultStoredRecords,
} from "../../types/vault";
import { IndexedDBError } from "../files/IndexedDBService";
import type { PersistenceStore } from "../files/PersistenceStore";

/** Minimal worker surface so tests can inject a loopback. */
export interface VaultWorkerLike {
  postMessage(message: VaultRequest): void;
  terminate(): void;
  onmessage: ((e: MessageEvent<VaultReply>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
}

const defaultWorkerFactory = (): VaultWorkerLike =>
  new Worker(new URL("./vault.worker.ts", import.meta.url), { type: "module" }) as unknown as VaultWorkerLike;

export type VaultPersistence = Pick<PersistenceStore, "getVaultRecords" | "putVaultImage" | "putVaultFailedAttempts" | "clearVault">;

/** Where the counter mirror lives. `localStorage` in the app; a stub in tests; null when unavailable. */
export type CounterMirror = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const ATTEMPTS_MIRROR_KEY = "jspro.vault.failedAttempts";

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface VaultClientOptions {
  store: VaultPersistence;
  workerFactory?: () => VaultWorkerLike;
  /** Defaults to `localStorage` when it can be used. Pass null to disable the mirror. */
  mirror?: CounterMirror | null;
  timers?: Timers;
  /** Where user activity is seen, to reset the auto-lock timer. Defaults to `document` when present. */
  activityTarget?: Pick<EventTarget, "addEventListener" | "removeEventListener"> | null;
  attemptLimit?: number;
  autoLockMinutes?: VaultAutoLockMinutes;
}

/** Typed failure with a user-safe message. Never carries a password, token or key. */
export class VaultError extends Error {
  constructor(
    readonly code: VaultErrorCode,
    message: string,
    /** After a wrong password: attempts left before the vault is erased. */
    readonly attemptsLeft?: number,
  ) {
    super(message);
    this.name = "VaultError";
  }
}

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "touchstart"] as const;
/** Activity resets the timer at most this often, so a typing burst is not a timer storm. */
const ACTIVITY_THROTTLE_MS = 5_000;

export interface VaultFetchResult {
  status: number;
  headers: Headers;
  body: string;
}

type Pending = { resolve: (r: VaultReply) => void; reject: (e: unknown) => void };

function clampLimit(n: number): number {
  const { min, max } = VAULT_ATTEMPT_LIMIT_RANGE;
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : 5;
}

export class VaultClient {
  private readonly store: VaultPersistence;
  private readonly workerFactory: () => VaultWorkerLike;
  private readonly mirror: CounterMirror | null;
  private readonly timers: Timers;
  private readonly activityTarget: VaultClientOptions["activityTarget"];

  private attemptLimit: number;
  private autoLockMinutes: VaultAutoLockMinutes;
  private snapshot: VaultSnapshot = { status: "absent", attemptsLeft: null, items: [] };
  private failedAttempts = 0;
  /** Generation of the stored vault this tab last loaded or saved. A save from a stale tab is refused. */
  private generation: number | null = null;
  private worker: VaultWorkerLike | null = null;
  private pending = new Map<RequestId, Pending>();
  private nextId = 0;
  private lockTimer: unknown = null;
  private lastActivity = 0;
  private activityBound = false;
  private persistChain: Promise<void> = Promise.resolve();
  private opChain: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<() => void>();
  private loaded = false;

  constructor(options: VaultClientOptions) {
    this.store = options.store;
    this.workerFactory = options.workerFactory ?? defaultWorkerFactory;
    this.mirror = options.mirror === undefined ? defaultMirror() : options.mirror;
    this.timers = options.timers ?? { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h as number) };
    this.activityTarget = options.activityTarget === undefined ? (typeof document !== "undefined" ? document : null) : options.activityTarget;
    this.attemptLimit = clampLimit(options.attemptLimit ?? 5);
    this.autoLockMinutes = pickAutoLock(options.autoLockMinutes ?? 15);
  }

  // ---- store-like surface (useSyncExternalStore compatible) ----

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): VaultSnapshot => this.snapshot;

  private publish(next: VaultSnapshot): void {
    this.snapshot = next;
    for (const l of [...this.listeners]) l();
  }

  private lockedSnapshot(): VaultSnapshot {
    return { status: "locked", attemptsLeft: Math.max(0, this.attemptLimit - this.failedAttempts), items: [] };
  }

  // ---- settings ----

  setAttemptLimit(limit: number): void {
    this.attemptLimit = clampLimit(limit);
    if (this.snapshot.status === "locked") this.publish(this.lockedSnapshot());
  }

  setAutoLockMinutes(minutes: number): void {
    this.autoLockMinutes = pickAutoLock(minutes);
    if (this.snapshot.status === "unlocked") this.resetLockTimer();
  }

  // ---- lifecycle ----

  /**
   * Reads the stored vault state (absent or locked) and applies the counter rules: a counter at or above the
   * limit, or a vault with missing/odd parts, is wiped. Call once at startup.
   */
  load(): Promise<VaultSnapshot> {
    return this.serial(async () => {
      await this.loadInner();
      return this.snapshot;
    });
  }

  private async loadInner(): Promise<void> {
    const records = await this.store.getVaultRecords();
    this.loaded = true;
    this.generation = records.generation;
    if (records.header === null) {
      this.failedAttempts = 0;
      this.writeMirror(0);
      // Parts of a vault without its header cannot have come from JSPro: that is tampering.
      if (records.manifest !== null || records.items.length > 0) await this.wipe();
      else this.publish({ status: "absent", attemptsLeft: null, items: [] });
      return;
    }
    this.failedAttempts = this.effectiveCounter(records);
    if (this.failedAttempts >= this.attemptLimit) {
      await this.wipe();
      return;
    }
    this.publish(this.lockedSnapshot());
  }

  /** Creates a vault and leaves it unlocked. The password is at least 12 characters (checked in the worker). */
  create(password: string): Promise<VaultSnapshot> {
    return this.serial(async () => {
      await this.ensureLoaded();
      if (this.snapshot.status !== "absent") throw new VaultError("exists", "A credential vault already exists.");
      this.startWorker();
      try {
        this.generation = null; // creating: storage must hold no vault, or the save is refused
        await this.request({ type: "init", id: this.newId(), image: null });
        const reply = await this.expectState({ type: "create", id: this.newId(), password });
        if (reply.image === undefined) throw new VaultError("worker", "The credential vault stopped unexpectedly.");
        await this.savePersistedImage(reply.image);
        this.failedAttempts = 0;
        await this.saveCounter(0);
        this.enterUnlocked(reply.snapshot);
        return this.snapshot;
      } catch (e) {
        // The save is one atomic transaction, so a failed create leaves nothing behind. Never clear the store
        // here: after a conflict it holds ANOTHER tab's vault.
        this.stopWorker();
        throw toConflictError(e);
      }
    });
  }

  /** Unlocks the vault. Counts the attempt before verifying; wipes at the limit and on tampering. */
  unlock(password: string): Promise<VaultSnapshot> {
    return this.serial(async () => {
      await this.ensureLoaded();
      if (this.snapshot.status === "absent") throw new VaultError("absent", "There is no credential vault yet.");
      if (this.snapshot.status === "unlocked") return this.snapshot;
      const records = await this.store.getVaultRecords();
      this.generation = records.generation;
      const image = toImage(records);
      if (image === null) return this.wipeAndThrow("tampered");
      this.failedAttempts = this.effectiveCounter(records);
      if (this.failedAttempts >= this.attemptLimit) return this.wipeAndThrow("erased");

      // Increment, persist, THEN verify. If the counter cannot be saved the attempt does not proceed.
      this.failedAttempts += 1;
      await this.saveCounter(this.failedAttempts);

      this.startWorker();
      try {
        await this.request({ type: "init", id: this.newId(), image });
        const reply = await this.expectState({ type: "unlock", id: this.newId(), password });
        this.failedAttempts = 0;
        await this.saveCounter(0).catch(() => undefined); // a correct password must not fail on a counter write
        this.enterUnlocked(reply.snapshot);
        return this.snapshot;
      } catch (e) {
        this.stopWorker();
        if (e instanceof VaultError && e.code === "tampered") return this.wipeAndThrow("tampered");
        if (e instanceof VaultError && e.code === "wrong-password") {
          const left = this.attemptLimit - this.failedAttempts;
          if (left <= 0) return this.wipeAndThrow("erased");
          this.publish(this.lockedSnapshot());
          throw new VaultError("wrong-password", `Wrong password. ${left} ${left === 1 ? "attempt" : "attempts"} left before the vault is erased.`, left);
        }
        throw e;
      }
    });
  }

  /** Locks: terminates the worker, which drops every key. Safe to call at any time. */
  lock(): void {
    if (this.snapshot.status !== "unlocked") return;
    this.stopWorker();
    this.publish(this.lockedSnapshot());
  }

  /** Erases the vault: clears the store and terminates the worker. The caller confirms with the user first. */
  erase(): Promise<VaultSnapshot> {
    return this.serial(async () => {
      this.stopWorker();
      this.failedAttempts = 0;
      this.writeMirror(0);
      await this.store.clearVault();
      this.publish({ status: "absent", attemptsLeft: null, items: [] });
      return this.snapshot;
    });
  }

  dispose(): void {
    this.stopWorker();
    this.listeners.clear();
  }

  // ---- items ----

  add(input: { label: string; kind: VaultItemKind; allowedOrigin: string; secret: string }): Promise<VaultSnapshot> {
    return this.mutate({ type: "add", id: this.newId(), ...input });
  }

  replace(itemId: string, secret: string): Promise<VaultSnapshot> {
    return this.mutate({ type: "replace", id: this.newId(), itemId, secret });
  }

  remove(itemId: string): Promise<VaultSnapshot> {
    return this.mutate({ type: "delete", id: this.newId(), itemId });
  }

  /**
   * Re-wraps the master key under a new password. The attempt is counted first; a wrong current password
   * is a failed attempt like any other and can erase the vault at the limit.
   */
  changePassword(currentPassword: string, newPassword: string): Promise<VaultSnapshot> {
    return this.serial(async () => {
      this.requireUnlocked();
      this.failedAttempts += 1;
      await this.saveCounter(this.failedAttempts);
      try {
        const reply = await this.expectState({ type: "changePassword", id: this.newId(), currentPassword, newPassword });
        if (reply.image === undefined) throw new VaultError("worker", "The credential vault stopped unexpectedly.");
        // The current password was accepted, so it was not a guess: give the attempt back BEFORE saving, so a
        // failed save does not leave the counter one higher.
        this.failedAttempts = 0;
        await this.saveCounter(0).catch(() => undefined);
        await this.savePersistedImage(reply.image);
        this.touch();
        this.publish({ ...reply.snapshot, attemptsLeft: null });
        return this.snapshot;
      } catch (e) {
        if (e instanceof VaultError && e.code === "tampered") {
          this.stopWorker();
          return this.wipeAndThrow("tampered");
        }
        if (e instanceof VaultError && e.code === "wrong-password") {
          const left = this.attemptLimit - this.failedAttempts;
          if (left <= 0) {
            this.stopWorker();
            return this.wipeAndThrow("erased");
          }
          throw new VaultError("wrong-password", `Wrong current password. ${left} ${left === 1 ? "attempt" : "attempts"} left before the vault is erased.`, left);
        }
        // Not a password failure (bad new password, save error): it was not a guess, so give the attempt back.
        if (e instanceof VaultError && e.code === "invalid-request") {
          this.failedAttempts = Math.max(0, this.failedAttempts - 1);
          await this.saveCounter(this.failedAttempts).catch(() => undefined);
        }
        throw e;
      }
    });
  }

  // ---- authenticated fetch ----

  /**
   * Sends a request with the stored credential. The token never leaves the worker; only the response comes
   * back. The URL must be on the credential's allowed origin or the worker refuses it.
   */
  async fetchWith(
    itemId: string,
    url: string,
    init: { method?: VaultFetchMethod; headers?: Record<string, string>; body?: string; signal?: AbortSignal | null } = {},
  ): Promise<VaultFetchResult> {
    this.requireUnlocked();
    const signal = init.signal ?? undefined;
    if (signal?.aborted === true) throw new VaultError("aborted", "The request was cancelled.");
    this.touch();
    const id = this.newId();
    const onAbort = () => this.worker?.postMessage({ type: "abort", id: this.newId(), target: id });
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const reply = await this.request({
        type: "fetchWith",
        id,
        itemId,
        url,
        method: init.method ?? "GET",
        ...(init.headers !== undefined ? { headers: init.headers } : {}),
        ...(init.body !== undefined ? { body: init.body } : {}),
      });
      if (reply.type !== "fetched") throw new VaultError("worker", "The credential vault stopped unexpectedly.");
      // Quiet lastUsedAt save. Storage errors are already reported by the store, but a conflict means another tab
      // changed or erased the vault: lock instead of carrying on with a stale copy.
      if (reply.image !== undefined) void this.queueSave(reply.image).catch((e) => this.lockOnConflict(e));
      this.touch();
      return { status: reply.status, headers: toHeaders(reply.headers), body: reply.body };
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
  }

  /**
   * A `fetch`-shaped function bound to one credential, for `GitHubClient`'s injectable `fetch`. It accepts a
   * URL string and the usual init (method, headers, body, signal); any Authorization header is ignored.
   */
  fetchFor(itemId: string): typeof fetch {
    return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method ?? "GET").toUpperCase() as VaultFetchMethod;
      const headers: Record<string, string> = {};
      new Headers(init?.headers).forEach((value, name) => (headers[name] = value));
      const body = typeof init?.body === "string" ? init.body : undefined;
      try {
        const res = await this.fetchWith(itemId, url, { method, headers, ...(body !== undefined ? { body } : {}), signal: init?.signal ?? null });
        const noBody = res.status === 204 || res.status === 205 || res.status === 304;
        return new Response(noBody ? null : res.body, { status: res.status, headers: res.headers });
      } catch (e) {
        if (e instanceof VaultError && e.code === "aborted") throw new DOMException("The request was cancelled.", "AbortError");
        throw e;
      }
    }) as typeof fetch;
  }

  // ---- internals ----

  private requireUnlocked(): void {
    if (this.snapshot.status !== "unlocked" || this.worker === null) throw new VaultError("locked", "The credential vault is locked.");
  }

  private async ensureLoaded(): Promise<void> {
    if (!this.loaded) await this.loadInner();
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.opChain.then(work, work);
    this.opChain = run.catch(() => undefined);
    return run;
  }

  private mutate(req: Extract<VaultRequest, { type: "add" | "replace" | "delete" }>): Promise<VaultSnapshot> {
    return this.serial(async () => {
      this.requireUnlocked();
      this.touch();
      const reply = await this.expectState(req);
      if (reply.image === undefined) throw new VaultError("worker", "The credential vault stopped unexpectedly.");
      await this.savePersistedImage(reply.image);
      this.publish({ ...reply.snapshot, attemptsLeft: null });
      return this.snapshot;
    });
  }

  /** Saves a changed image. If saving fails the vault locks (the worker's copy is ahead of storage) and the error surfaces. */
  private async savePersistedImage(image: VaultImage): Promise<void> {
    try {
      await this.queueSave(image);
    } catch (e) {
      if (this.snapshot.status === "unlocked") {
        this.stopWorker();
        this.publish(this.lockedSnapshot());
      }
      throw toConflictError(e);
    }
  }

  /** Saves with the generation this tab knows; a stale tab is refused ("conflict") and the generation moves on. */
  private queueSave(image: VaultImage): Promise<void> {
    const run = this.persistChain.then(async () => {
      this.generation = await this.store.putVaultImage(image, this.generation);
    });
    this.persistChain = run.catch(() => undefined);
    return run;
  }

  private lockOnConflict(e: unknown): void {
    if (!(e instanceof IndexedDBError) || e.code !== "conflict") return;
    if (this.snapshot.status === "unlocked") {
      this.stopWorker();
      this.publish(this.lockedSnapshot());
    }
  }

  private effectiveCounter(records: VaultStoredRecords): number {
    const mirrored = this.readMirror();
    const stored = Number.isFinite(records.failedAttempts) && records.failedAttempts > 0 ? Math.floor(records.failedAttempts) : 0;
    return Math.max(stored, mirrored);
  }

  private async saveCounter(n: number): Promise<void> {
    this.writeMirror(n);
    await this.store.putVaultFailedAttempts(n);
  }

  private readMirror(): number {
    try {
      const v = Number(this.mirror?.getItem(ATTEMPTS_MIRROR_KEY));
      return Number.isInteger(v) && v > 0 ? v : 0;
    } catch {
      return 0;
    }
  }

  private writeMirror(n: number): void {
    try {
      if (n <= 0) this.mirror?.removeItem(ATTEMPTS_MIRROR_KEY);
      else this.mirror?.setItem(ATTEMPTS_MIRROR_KEY, String(n));
    } catch {
      /* storage blocked: the IndexedDB counter still applies */
    }
  }

  private async wipe(): Promise<void> {
    this.stopWorker();
    this.failedAttempts = 0;
    try {
      await this.store.clearVault();
      this.writeMirror(0);
    } catch (e) {
      // Could not erase: keep the counter high so the next start tries again, and say so.
      this.publish({ status: "absent", attemptsLeft: null, items: [] });
      throw e;
    }
    this.publish({ status: "absent", attemptsLeft: null, items: [] });
  }

  private async wipeAndThrow(code: "tampered" | "erased"): Promise<never> {
    await this.wipe();
    throw new VaultError(
      code,
      code === "tampered"
        ? "The credential vault was damaged or changed outside JSPro and has been erased. Add your tokens again."
        : "Too many wrong passwords. The credential vault has been erased. Add your tokens again.",
    );
  }

  // ---- worker transport ----

  private newId(): RequestId {
    return asRequestId(`v${++this.nextId}`);
  }

  private startWorker(): void {
    this.stopWorker();
    let worker: VaultWorkerLike;
    try {
      worker = this.workerFactory();
    } catch {
      throw new VaultError("worker", "The credential vault could not start in this browser.");
    }
    worker.onmessage = (e) => {
      if (this.worker !== worker) return;
      const reply = e.data;
      const waiter = this.pending.get(reply.id);
      if (waiter === undefined) return;
      this.pending.delete(reply.id);
      waiter.resolve(reply);
    };
    worker.onerror = () => {
      if (this.worker !== worker) return;
      this.stopWorker();
      if (this.snapshot.status === "unlocked") this.publish(this.lockedSnapshot());
    };
    this.worker = worker;
  }

  private stopWorker(): void {
    const worker = this.worker;
    this.worker = null;
    this.clearLockTimer();
    this.unbindActivity();
    if (worker !== null) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    }
    const dropped = [...this.pending.values()];
    this.pending.clear();
    for (const p of dropped) p.reject(new VaultError("locked", "The credential vault is locked."));
  }

  private request(req: VaultRequest): Promise<VaultReply> {
    const worker = this.worker;
    if (worker === null) return Promise.reject(new VaultError("locked", "The credential vault is locked."));
    return new Promise<VaultReply>((resolve, reject) => {
      this.pending.set(req.id as RequestId, { resolve, reject });
      worker.postMessage(req);
    }).then((reply) => {
      if (reply.type === "error") throw new VaultError(reply.code, reply.message);
      return reply;
    });
  }

  private async expectState(req: VaultRequest): Promise<Extract<VaultReply, { type: "state" }>> {
    const reply = await this.request(req);
    if (reply.type !== "state") throw new VaultError("worker", "The credential vault stopped unexpectedly.");
    return reply;
  }

  // ---- auto-lock ----

  private enterUnlocked(snapshot: VaultSnapshot): void {
    this.publish({ ...snapshot, attemptsLeft: null });
    this.lastActivity = Date.now();
    this.bindActivity();
    this.resetLockTimer();
  }

  /** Marks vault use or user activity: restarts the idle countdown. */
  touch(): void {
    if (this.snapshot.status === "unlocked") this.resetLockTimer();
  }

  private resetLockTimer(): void {
    this.clearLockTimer();
    this.lockTimer = this.timers.setTimeout(() => this.lock(), this.autoLockMinutes * 60_000);
  }

  private clearLockTimer(): void {
    if (this.lockTimer !== null) this.timers.clearTimeout(this.lockTimer);
    this.lockTimer = null;
  }

  private readonly onActivity = (): void => {
    const t = Date.now();
    if (t - this.lastActivity < ACTIVITY_THROTTLE_MS) return;
    this.lastActivity = t;
    this.touch();
  };

  private bindActivity(): void {
    if (this.activityBound || !this.activityTarget) return;
    for (const name of ACTIVITY_EVENTS) this.activityTarget.addEventListener(name, this.onActivity, { passive: true } as AddEventListenerOptions);
    this.activityBound = true;
  }

  private unbindActivity(): void {
    if (!this.activityBound || !this.activityTarget) return;
    for (const name of ACTIVITY_EVENTS) this.activityTarget.removeEventListener(name, this.onActivity);
    this.activityBound = false;
  }
}

function toConflictError(e: unknown): unknown {
  return e instanceof IndexedDBError && e.code === "conflict" ? new VaultError("conflict", e.message) : e;
}

function toImage(records: VaultStoredRecords): VaultImage | null {
  if (records.header === null) return null;
  return { header: records.header, manifest: records.manifest, items: records.items };
}

function pickAutoLock(minutes: number): VaultAutoLockMinutes {
  return VAULT_AUTO_LOCK_MINUTES_OPTIONS.find((m) => m === minutes) ?? 15;
}

function toHeaders(h: { contentType: string | null; link: string | null; rateLimitLimit: string | null; rateLimitRemaining: string | null; rateLimitReset: string | null }): Headers {
  const out = new Headers();
  const set = (name: string, v: string | null) => v !== null && out.set(name, v);
  set("content-type", h.contentType);
  set("link", h.link);
  set("x-ratelimit-limit", h.rateLimitLimit);
  set("x-ratelimit-remaining", h.rateLimitRemaining);
  set("x-ratelimit-reset", h.rateLimitReset);
  return out;
}

function defaultMirror(): CounterMirror | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // accessing it can throw SecurityError
  }
}
