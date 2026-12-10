// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { IndexedDBService } from "../../src/services/files/IndexedDBService";
import { MemoryStore } from "../../src/services/files/MemoryStore";
import { ATTEMPTS_MIRROR_KEY, VaultClient, VaultError, type CounterMirror, type Timers, type VaultPersistence } from "../../src/services/vault/VaultClient";
import type { VaultReply, VaultRequest } from "../../src/types/protocol/vault";
import { LoopbackVaultWorker } from "./loopbackVaultWorker";
import { containsText, FAKE_TOKEN, fastKdf, GITHUB, PW, PW2 } from "./vaultRig";

let dbCount = 0;
const services: IndexedDBService[] = [];
afterEach(() => services.splice(0).forEach((s) => s.close()));

function newStore(name = `vault-test-${++dbCount}`) {
  const svc = new IndexedDBService({ name });
  services.push(svc);
  return svc;
}

class MapMirror implements CounterMirror {
  readonly map = new Map<string, string>();
  getItem = (k: string) => this.map.get(k) ?? null;
  setItem = (k: string, v: string) => void this.map.set(k, v);
  removeItem = (k: string) => void this.map.delete(k);
}

/** Manual timers: nothing fires until the test advances the clock. */
class FakeTimers implements Timers {
  private nextHandle = 1;
  readonly pending = new Map<number, { at: number; fn: () => void }>();
  now = 0;
  setTimeout(fn: () => void, ms: number): unknown {
    const h = this.nextHandle++;
    this.pending.set(h, { at: this.now + ms, fn });
    return h;
  }
  clearTimeout(h: unknown): void {
    this.pending.delete(h as number);
  }
  advance(ms: number): void {
    this.now += ms;
    for (const [h, t] of [...this.pending]) {
      if (t.at <= this.now) {
        this.pending.delete(h);
        t.fn();
      }
    }
  }
}

class FakeActivity extends EventTarget {}

interface Rig {
  client: VaultClient;
  store: VaultPersistence & IndexedDBService;
  mirror: MapMirror;
  timers: FakeTimers;
  activity: FakeActivity;
  workers: LoopbackVaultWorker[];
  traffic: unknown[];
  terminated: () => number;
  fetchCalls: { url: string; init: RequestInit }[];
}

function rig(options: { store?: IndexedDBService; mirror?: MapMirror; attemptLimit?: number; fetch?: typeof fetch } = {}): Rig {
  const store = options.store ?? newStore();
  const mirror = options.mirror ?? new MapMirror();
  const timers = new FakeTimers();
  const activity = new FakeActivity();
  const workers: LoopbackVaultWorker[] = [];
  const traffic: unknown[] = [];
  const fetchCalls: Rig["fetchCalls"] = [];
  const fetchFn =
    options.fetch ??
    ((async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: String(input), init: init ?? {} });
      return new Response('{"ok":true}', { status: 200, headers: { "content-type": "application/json", "x-ratelimit-remaining": "42" } });
    }) as typeof fetch);
  let terminatedCount = 0;
  const client = new VaultClient({
    store,
    mirror,
    timers,
    activityTarget: activity,
    attemptLimit: options.attemptLimit ?? 5,
    workerFactory: () => {
      const w = new LoopbackVaultWorker({ kdf: fastKdf, fetch: fetchFn }, (_d, m) => traffic.push(m));
      const terminate = w.terminate.bind(w);
      w.terminate = () => {
        terminatedCount++;
        terminate();
      };
      workers.push(w);
      return w;
    },
  });
  return { client, store, mirror, timers, activity, workers, traffic, terminated: () => terminatedCount, fetchCalls };
}

/** Writes an image the way an attacker with storage access would: with the current generation, so it is accepted. */
async function putImage(store: IndexedDBService, image: Parameters<IndexedDBService["putVaultImage"]>[0]): Promise<void> {
  await store.putVaultImage(image, (await store.getVaultRecords()).generation);
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (e instanceof VaultError) return e.code;
    throw e;
  }
}

async function withToken(r: Rig) {
  await r.client.load();
  await r.client.create(PW);
  const snap = await r.client.add({ label: "GitHub", kind: "github-token", allowedOrigin: GITHUB, secret: FAKE_TOKEN });
  return snap.items[0]!.id;
}

describe("VaultClient lifecycle", () => {
  it("starts absent, creates, persists ciphertext, locks, and unlocks again after a restart", async () => {
    const store = newStore("vault-restart");
    const a = rig({ store });
    expect((await a.client.load()).status).toBe("absent");
    expect((await a.client.create(PW)).status).toBe("unlocked");
    await a.client.add({ label: "GitHub", kind: "github-token", allowedOrigin: GITHUB, secret: FAKE_TOKEN });
    a.client.lock();
    expect(a.client.getSnapshot()).toMatchObject({ status: "locked", items: [], attemptsLeft: 5 });
    expect(a.terminated()).toBeGreaterThan(0);

    // "Reload": a new client over the same database.
    const b = rig({ store, mirror: a.mirror });
    expect((await b.client.load()).status).toBe("locked");
    const snap = await b.client.unlock(PW);
    expect(snap.status).toBe("unlocked");
    expect(snap.items).toHaveLength(1);
    expect(snap.items[0]).toMatchObject({ label: "GitHub", allowedOrigin: GITHUB });
  });

  it("refuses create when a vault exists and unlock when none does", async () => {
    const r = rig();
    await r.client.load();
    expect(await code(r.client.unlock(PW))).toBe("absent");
    await r.client.create(PW);
    expect(await code(r.client.create(PW))).toBe("exists");
  });

  it("a failed create (short password) leaves nothing behind", async () => {
    const r = rig();
    await r.client.load();
    expect(await code(r.client.create("short"))).toBe("invalid-request");
    expect(r.client.getSnapshot().status).toBe("absent");
    expect((await r.store.getVaultRecords()).header).toBeNull();
    expect(r.workers.every((_, i) => i < r.terminated())).toBe(true);
  });

  it("add, replace and delete are saved before they resolve", async () => {
    const r = rig();
    const id = await withToken(r);
    expect((await r.store.getVaultRecords()).items.map((i) => i.id)).toEqual([id]);
    await r.client.replace(id, "ghp_replacement_token");
    await r.client.remove(id);
    const stored = await r.store.getVaultRecords();
    expect(stored.items).toEqual([]);
    expect(r.client.getSnapshot().items).toEqual([]);
  });

  it("subscribers hear every snapshot change", async () => {
    const r = rig();
    const seen: string[] = [];
    r.client.subscribe(() => seen.push(r.client.getSnapshot().status));
    await r.client.load();
    await r.client.create(PW);
    r.client.lock();
    expect(seen).toEqual(["absent", "unlocked", "locked"]);
  });

  it("erase clears the store and resets the counter", async () => {
    const r = rig();
    await withToken(r);
    r.client.lock();
    await code(r.client.unlock("wrong wrong wrong"));
    expect(r.mirror.map.get(ATTEMPTS_MIRROR_KEY)).toBe("1");
    await r.client.erase();
    expect(r.client.getSnapshot().status).toBe("absent");
    expect(await r.store.getVaultRecords()).toEqual({ header: null, manifest: null, items: [], failedAttempts: 0, generation: null });
    expect(r.mirror.map.has(ATTEMPTS_MIRROR_KEY)).toBe(false);
  });
});

describe("VaultClient failed attempts and wipe", () => {
  it("saves the counter BEFORE the unlock request reaches the worker", async () => {
    const r = rig();
    await withToken(r);
    r.client.lock();
    let seenAtUnlock: number | null = null;
    const original = r.store.getVaultRecords.bind(r.store);
    // Observe the stored counter at the moment the worker receives `unlock`.
    const ClientCtor = VaultClient;
    const probe = new ClientCtor({
      store: r.store,
      mirror: r.mirror,
      timers: r.timers,
      activityTarget: null,
      workerFactory: () => {
        const w = new LoopbackVaultWorker({ kdf: fastKdf });
        const post = w.postMessage.bind(w);
        w.postMessage = (m: VaultRequest) => {
          if (m.type === "unlock") void original().then((rec) => (seenAtUnlock = rec.failedAttempts));
          post(m);
        };
        return w;
      },
    });
    await probe.load();
    await probe.unlock(PW);
    expect(seenAtUnlock).toBe(1); // already persisted as 1 while the password was still unverified
    expect((await r.store.getVaultRecords()).failedAttempts).toBe(0); // reset on success
  });

  it("an attempt that never finishes (tab closed mid-verify) still counts", async () => {
    const store = newStore("vault-midattempt");
    const a = rig({ store });
    await withToken(a);
    a.client.lock();
    // Worker that swallows `unlock` and never answers.
    const hang = new VaultClient({
      store,
      mirror: a.mirror,
      timers: a.timers,
      activityTarget: null,
      workerFactory: () => {
        const w = new LoopbackVaultWorker({ kdf: fastKdf });
        const post = w.postMessage.bind(w);
        w.postMessage = (m: VaultRequest) => {
          if (m.type !== "unlock") post(m);
        };
        return w;
      },
    });
    await hang.load();
    void hang.unlock(PW).catch(() => undefined);
    await new Promise((res) => setTimeout(res, 20));
    const b = rig({ store, mirror: a.mirror });
    await b.client.load();
    expect(b.client.getSnapshot().attemptsLeft).toBe(4);
  });

  it("counts down 4, 3, 2, 1 and wipes everything on the 5th wrong password", async () => {
    const r = rig();
    await withToken(r);
    r.client.lock();
    const lefts: (number | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      try {
        await r.client.unlock("definitely wrong");
      } catch (e) {
        expect(e).toBeInstanceOf(VaultError);
        expect((e as VaultError).code).toBe("wrong-password");
        lefts.push((e as VaultError).attemptsLeft);
      }
    }
    expect(lefts).toEqual([4, 3, 2, 1]);
    expect(r.client.getSnapshot()).toMatchObject({ status: "locked", attemptsLeft: 1 });

    expect(await code(r.client.unlock("definitely wrong"))).toBe("erased");
    expect(r.client.getSnapshot()).toEqual({ status: "absent", attemptsLeft: null, items: [] });
    expect(await r.store.getVaultRecords()).toEqual({ header: null, manifest: null, items: [], failedAttempts: 0, generation: null });
    // The correct password no longer helps: the vault is gone.
    expect(await code(r.client.unlock(PW))).toBe("absent");
  });

  it("a correct password resets the counter", async () => {
    const r = rig();
    await withToken(r);
    r.client.lock();
    await code(r.client.unlock("wrong wrong wrong"));
    await code(r.client.unlock("wrong wrong wrong"));
    expect(r.client.getSnapshot().attemptsLeft).toBe(3);
    await r.client.unlock(PW);
    r.client.lock();
    expect(r.client.getSnapshot().attemptsLeft).toBe(5);
    expect(r.mirror.map.has(ATTEMPTS_MIRROR_KEY)).toBe(false);
  });

  it("honours the attempt limit setting (3 to 10) and clamps outside values", async () => {
    const r = rig({ attemptLimit: 3 });
    await withToken(r);
    r.client.lock();
    await code(r.client.unlock("wrong wrong wrong"));
    await code(r.client.unlock("wrong wrong wrong"));
    expect(await code(r.client.unlock("wrong wrong wrong"))).toBe("erased");
    const clamped = rig({ attemptLimit: 99 });
    clamped.client.setAttemptLimit(1);
    await withToken(clamped);
    clamped.client.lock();
    expect(clamped.client.getSnapshot().attemptsLeft).toBe(3);
  });

  it("lowering the limit below the stored count wipes at the next unlock", async () => {
    const r = rig({ attemptLimit: 10 });
    await withToken(r);
    r.client.lock();
    for (let i = 0; i < 4; i++) await code(r.client.unlock("wrong wrong wrong"));
    r.client.setAttemptLimit(3);
    expect(await code(r.client.unlock(PW))).toBe("erased");
  });

  it("mirrors the counter in localStorage: rolling IndexedDB back to a lower count does not help (carry-in 4)", async () => {
    const store = newStore("vault-rollback");
    const a = rig({ store });
    await withToken(a);
    a.client.lock();
    for (let i = 0; i < 3; i++) await code(a.client.unlock("wrong wrong wrong"));
    await store.putVaultFailedAttempts(0); // attacker restores an older IndexedDB copy
    const b = rig({ store, mirror: a.mirror });
    await b.client.load();
    expect(b.client.getSnapshot().attemptsLeft).toBe(2);
  });

  it("documented limit: clearing the mirror AND rolling back IndexedDB resets the counter", async () => {
    const store = newStore("vault-rollback-both");
    const a = rig({ store });
    await withToken(a);
    a.client.lock();
    for (let i = 0; i < 3; i++) await code(a.client.unlock("wrong wrong wrong"));
    await store.putVaultFailedAttempts(0);
    const b = rig({ store, mirror: new MapMirror() });
    await b.client.load();
    expect(b.client.getSnapshot().attemptsLeft).toBe(5);
  });

  it("a counter already at the limit wipes on load", async () => {
    const store = newStore("vault-atlimit");
    const a = rig({ store });
    await withToken(a);
    a.client.lock();
    await store.putVaultFailedAttempts(5);
    const b = rig({ store, mirror: a.mirror });
    expect((await b.client.load()).status).toBe("absent");
    expect((await store.getVaultRecords()).header).toBeNull();
  });

  it("refuses to try a password at all if the counter cannot be saved", async () => {
    const r = rig();
    await withToken(r);
    r.client.lock();
    vi.spyOn(r.store, "putVaultFailedAttempts").mockRejectedValueOnce(new Error("disk full"));
    const before = r.workers.length;
    await expect(r.client.unlock(PW)).rejects.toThrow("disk full");
    expect(r.workers).toHaveLength(before); // no worker was even started
  });
});

describe("VaultClient tamper wipe", () => {
  async function tampered(edit: (store: IndexedDBService) => Promise<void>): Promise<{ r: Rig; result: string }> {
    const r = rig();
    await withToken(r);
    r.client.lock();
    await edit(r.store);
    return { r, result: await code(r.client.unlock(PW)) };
  }

  it("a flipped bit in a container erases the vault, with no attempt left to retry", async () => {
    const { r, result } = await tampered(async (store) => {
      const rec = await store.getVaultRecords();
      const item = rec.items[0]!;
      item.record[70] = item.record[70]! ^ 1;
      await putImage(store, { header: rec.header!, manifest: rec.manifest, items: rec.items });
    });
    expect(result).toBe("tampered");
    expect(r.client.getSnapshot().status).toBe("absent");
    expect((await r.store.getVaultRecords()).header).toBeNull();
  });

  it("an edited header, a deleted container and a deleted manifest each erase the vault", async () => {
    for (const edit of [
      async (s: IndexedDBService) => {
        const rec = await s.getVaultRecords();
        rec.header![30] = rec.header![30]! ^ 1;
        await putImage(s, { header: rec.header!, manifest: rec.manifest, items: rec.items });
      },
      async (s: IndexedDBService) => {
        const rec = await s.getVaultRecords();
        await putImage(s, { header: rec.header!, manifest: rec.manifest, items: [] });
      },
      async (s: IndexedDBService) => {
        const rec = await s.getVaultRecords();
        await putImage(s, { header: rec.header!, manifest: null, items: rec.items });
      },
    ]) {
      const { r, result } = await tampered(edit);
      expect(result).toBe("tampered");
      expect(r.client.getSnapshot().status).toBe("absent");
    }
  });

  it("stored data that is not bytes at all counts as tampering", async () => {
    const name = "vault-garbage";
    const r = rig({ store: newStore(name) });
    await withToken(r);
    r.client.lock();
    r.store.close();
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open(name);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("vault", "readwrite");
        tx.objectStore("vault").put("not bytes", "manifest");
        tx.oncomplete = () => (db.close(), resolve());
        tx.onerror = () => reject(tx.error);
      };
    });
    expect(await code(r.client.unlock(PW))).toBe("tampered");
    expect(r.client.getSnapshot().status).toBe("absent");
  });

  it("vault parts without a header are erased on load", async () => {
    const store = newStore("vault-orphans");
    const a = rig({ store });
    await withToken(a);
    a.client.lock();
    const rec = await store.getVaultRecords();
    await store.clearVault();
    await putImage(store, { header: rec.header!, manifest: rec.manifest, items: rec.items });
    // Remove only the header, leaving orphans.
    await new Promise<void>((resolve) => {
      store.close();
      const open = indexedDB.open("vault-orphans");
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("vault", "readwrite");
        tx.objectStore("vault").delete("header");
        tx.oncomplete = () => (db.close(), resolve());
      };
    });
    const b = rig({ store, mirror: a.mirror });
    expect((await b.client.load()).status).toBe("absent");
    expect(await store.getVaultRecords()).toEqual({ header: null, manifest: null, items: [], failedAttempts: 0, generation: null });
  });
});

describe("VaultClient changePassword", () => {
  it("re-wraps: the new password unlocks and the old one does not", async () => {
    const r = rig();
    await withToken(r);
    await r.client.changePassword(PW, PW2);
    r.client.lock();
    expect(await code(r.client.unlock(PW))).toBe("wrong-password");
    expect((await r.client.unlock(PW2)).items).toHaveLength(1);
  });

  it("a wrong current password counts as a failed attempt and wipes at the limit (carry-in 2)", async () => {
    const r = rig({ attemptLimit: 3 });
    await withToken(r);
    expect(await code(r.client.changePassword("wrong wrong wrong", PW2))).toBe("wrong-password");
    expect((await r.store.getVaultRecords()).failedAttempts).toBe(1);
    expect(r.client.getSnapshot().status).toBe("unlocked");
    expect(await code(r.client.changePassword("wrong wrong wrong", PW2))).toBe("wrong-password");
    expect(await code(r.client.changePassword("wrong wrong wrong", PW2))).toBe("erased");
    expect(r.client.getSnapshot().status).toBe("absent");
    expect((await r.store.getVaultRecords()).header).toBeNull();
  });

  it("a failed save after a correct current password does not leave the counter raised", async () => {
    const r = rig();
    await withToken(r);
    vi.spyOn(r.store, "putVaultImage").mockRejectedValueOnce(new Error("quota"));
    await expect(r.client.changePassword(PW, PW2)).rejects.toThrow("quota");
    expect(r.client.getSnapshot().status).toBe("locked");
    expect((await r.store.getVaultRecords()).failedAttempts).toBe(0);
    expect(r.mirror.map.has(ATTEMPTS_MIRROR_KEY)).toBe(false);
  });

  it("a successful change resets the counter; a too-short new password is not a guess", async () => {
    const r = rig();
    await withToken(r);
    await code(r.client.changePassword("wrong wrong wrong", PW2));
    expect(await code(r.client.changePassword(PW, "short"))).toBe("invalid-request");
    expect((await r.store.getVaultRecords()).failedAttempts).toBe(1);
    await r.client.changePassword(PW, PW2);
    expect((await r.store.getVaultRecords()).failedAttempts).toBe(0);
  });
});

describe("VaultClient with two tabs on one store (stale writes are refused)", () => {
  /** Tab A creates the vault and a token; tab B unlocks the same stored vault. Both end up unlocked. */
  async function twoTabs() {
    const store = newStore();
    const a = rig({ store });
    await a.client.load();
    await a.client.create(PW);
    const snap = await a.client.add({ label: "GitHub", kind: "github-token", allowedOrigin: GITHUB, secret: FAKE_TOKEN });
    const b = rig({ store, mirror: a.mirror });
    await b.client.load();
    await b.client.unlock(PW);
    return { a, b, store, itemId: snap.items[0]!.id };
  }

  it("a password change in A is not undone by a later change in B: B locks, the new password still works", async () => {
    const { a, b, store } = await twoTabs();
    await a.client.changePassword(PW, PW2);
    const err = await b.client.add({ label: "Late", kind: "github-token", allowedOrigin: GITHUB, secret: "ghp_late" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VaultError);
    expect((err as VaultError).code).toBe("conflict");
    expect((err as VaultError).message).toMatch(/another tab/i);
    expect(b.client.getSnapshot().status).toBe("locked");

    a.client.lock();
    expect(await code(a.client.unlock(PW))).toBe("wrong-password"); // the old password did NOT come back
    const snap = await a.client.unlock(PW2);
    expect(snap.items.map((i) => i.label)).toEqual(["GitHub"]); // and B's token was not half-written
    expect((await store.getVaultRecords()).items).toHaveLength(1);
  });

  it("an erase in A is not undone by the quiet lastUsedAt save in B", async () => {
    const { a, b, store, itemId } = await twoTabs();
    await a.client.erase();
    await b.client.fetchWith(itemId, `${GITHUB}/user`); // refreshes lastUsedAt in the background
    await vi.waitFor(() => expect(b.client.getSnapshot().status).toBe("locked"));
    expect(await store.getVaultRecords()).toEqual({ header: null, manifest: null, items: [], failedAttempts: 0, generation: null });
    await a.client.load();
    expect(a.client.getSnapshot().status).toBe("absent");
  });

  it("a token A added is not dropped by B, and one A deleted does not come back", async () => {
    const { a, b, itemId } = await twoTabs();
    await a.client.add({ label: "Second", kind: "github-token", allowedOrigin: GITHUB, secret: "ghp_second" });
    expect(await code(b.client.remove(itemId))).toBe("conflict");
    a.client.lock();
    expect((await a.client.unlock(PW)).items.map((i) => i.label).sort()).toEqual(["GitHub", "Second"]);

    const tabC = rig({ store: a.store, mirror: a.mirror });
    await tabC.client.load();
    await tabC.client.unlock(PW);
    await a.client.remove(itemId);
    expect(await code(tabC.client.add({ label: "X", kind: "github-token", allowedOrigin: GITHUB, secret: "ghp_x" }))).toBe("conflict");
    a.client.lock();
    expect((await a.client.unlock(PW)).items.map((i) => i.label)).toEqual(["Second"]);
  });

  it("a stale tab cannot create a vault over one that exists", async () => {
    const store = newStore();
    const a = rig({ store });
    const b = rig({ store });
    await a.client.load();
    await b.client.load(); // both see "absent"
    await a.client.create(PW);
    expect(await code(b.client.create(PW2))).toBe("conflict");
    a.client.lock();
    expect((await a.client.unlock(PW)).status).toBe("unlocked");
  });
});

describe("VaultClient auto-lock", () => {
  it("locks after the idle time and terminates the worker (every key dropped)", async () => {
    const r = rig();
    await withToken(r);
    const before = r.terminated();
    r.timers.advance(14 * 60_000);
    expect(r.client.getSnapshot().status).toBe("unlocked");
    r.timers.advance(60_000);
    expect(r.client.getSnapshot().status).toBe("locked");
    expect(r.terminated()).toBeGreaterThan(before);
    expect(await code(r.client.fetchWith("x", `${GITHUB}/user`))).toBe("locked");
  });

  it("vault use and user activity restart the countdown; the setting changes it", async () => {
    const r = rig();
    const id = await withToken(r);
    r.timers.advance(10 * 60_000);
    await r.client.fetchWith(id, `${GITHUB}/user`);
    r.timers.advance(10 * 60_000);
    expect(r.client.getSnapshot().status).toBe("unlocked");
    // A user event restarts the countdown (events are throttled to one per 5 s of wall-clock time).
    const realNow = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(realNow + 6_000);
    r.activity.dispatchEvent(new Event("pointerdown"));
    r.timers.advance(14 * 60_000);
    expect(r.client.getSnapshot().status).toBe("unlocked");
    r.client.setAutoLockMinutes(5);
    r.timers.advance(5 * 60_000);
    expect(r.client.getSnapshot().status).toBe("locked");
  });

  it("stops listening for activity once locked", async () => {
    const r = rig();
    const add = vi.spyOn(r.activity, "addEventListener");
    const remove = vi.spyOn(r.activity, "removeEventListener");
    await withToken(r);
    expect(add).toHaveBeenCalled();
    r.client.lock();
    expect(remove.mock.calls.map((c) => c[0]).sort()).toEqual(["keydown", "pointerdown", "touchstart"]);
  });
});

describe("VaultClient authenticated fetch", () => {
  it("sends the token to api.github.com only, and returns a Response without it", async () => {
    const r = rig();
    const id = await withToken(r);
    const f = r.client.fetchFor(id);
    const res = await f(`${GITHUB}/user`, { headers: { Accept: "application/vnd.github+json", Authorization: "Bearer attacker" } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("x-ratelimit-remaining")).toBe("42");
    expect(r.fetchCalls).toHaveLength(1);
    expect(r.fetchCalls[0]!.url).toBe(`${GITHUB}/user`);
    expect((r.fetchCalls[0]!.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${FAKE_TOKEN}`);
  });

  it("a request to another origin is refused and reaches no network", async () => {
    const r = rig();
    const id = await withToken(r);
    await expect(r.client.fetchFor(id)("https://evil.example/steal")).rejects.toMatchObject({ code: "origin-refused" });
    expect(r.fetchCalls).toHaveLength(0);
  });

  it("the token never appears in any worker message, in storage, or in the snapshot", async () => {
    const r = rig();
    const id = await withToken(r);
    await r.client.fetchFor(id)(`${GITHUB}/user`);
    await r.client.replace(id, FAKE_TOKEN + "-v2");
    await r.client.fetchFor(id)(`${GITHUB}/user`);
    // The only request that carries the token is the one-time `add`/`replace` from the entry field.
    const requests = r.traffic.filter((m) => ["fetchWith", "unlock", "init", "create", "delete", "changePassword", "abort"].includes((m as VaultRequest).type));
    const replies = r.traffic.filter((m) => ["state", "error", "fetched"].includes((m as VaultReply).type));
    expect(requests.length).toBeGreaterThan(0);
    expect(replies.length).toBeGreaterThan(0);
    expect(containsText(replies, FAKE_TOKEN)).toBe(false);
    expect(containsText(requests, FAKE_TOKEN)).toBe(false);
    expect(containsText(r.traffic, "Bearer")).toBe(false);
    expect(containsText(await r.store.getVaultRecords(), FAKE_TOKEN)).toBe(false);
    expect(containsText(r.client.getSnapshot(), FAKE_TOKEN)).toBe(false);
  });

  it("an aborted signal cancels the request", async () => {
    const r = rig({
      fetch: ((_u: string, init?: RequestInit) =>
        new Promise((_res, rej) => init?.signal?.addEventListener("abort", () => rej(new DOMException("x", "AbortError"))))) as unknown as typeof fetch,
    });
    const id = await withToken(r);
    const ctl = new AbortController();
    const pending = r.client.fetchFor(id)(`${GITHUB}/user`, { signal: ctl.signal });
    await new Promise((res) => setTimeout(res, 10));
    ctl.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await expect(r.client.fetchFor(id)(`${GITHUB}/user`, { signal: ctl.signal })).rejects.toMatchObject({ name: "AbortError" });
  });

  it("lastUsedAt is saved quietly after a request", async () => {
    const r = rig();
    const id = await withToken(r);
    await r.client.fetchWith(id, `${GITHUB}/user`);
    await new Promise((res) => setTimeout(res, 20));
    r.client.lock();
    const snap = await r.client.unlock(PW);
    expect(snap.items[0]!.lastUsedAt).not.toBeNull();
  });
});

describe("VaultClient persistence failures", () => {
  it("if a change cannot be saved the vault locks and the error surfaces", async () => {
    const r = rig();
    await withToken(r);
    vi.spyOn(r.store, "putVaultImage").mockRejectedValueOnce(new Error("quota"));
    await expect(r.client.add({ label: "B", kind: "github-token", allowedOrigin: GITHUB, secret: "ghp_b" })).rejects.toThrow("quota");
    expect(r.client.getSnapshot().status).toBe("locked");
    // Storage still holds the last good state: the first token only.
    expect((await r.client.unlock(PW)).items).toHaveLength(1);
  });

  it("a worker crash locks the vault", async () => {
    const r = rig();
    await withToken(r);
    r.workers[r.workers.length - 1]!.onerror?.({ message: "boom" } as ErrorEvent);
    expect(r.client.getSnapshot().status).toBe("locked");
  });
});

describe("in-memory fallback store", () => {
  it("runs the same lifecycle on MemoryStore", async () => {
    const store = new MemoryStore();
    const client = new VaultClient({
      store,
      mirror: null,
      activityTarget: null,
      workerFactory: () => new LoopbackVaultWorker({ kdf: fastKdf }),
    });
    await client.load();
    await client.create(PW);
    await client.add({ label: "GitHub", kind: "github-token", allowedOrigin: GITHUB, secret: FAKE_TOKEN });
    client.lock();
    expect(await code(client.unlock("wrong wrong wrong"))).toBe("wrong-password");
    expect((await client.unlock(PW)).items).toHaveLength(1);
    client.dispose();
  });
});
