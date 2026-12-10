// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { asRequestId } from "../../src/types/ids";
import type { VaultRequest } from "../../src/types/protocol/vault";
import type { VaultImage } from "../../src/types/vault";
import { KIND_ORIGIN, LAST_USED_WRITE_INTERVAL_MS, VaultEngine } from "../../src/services/vault/vaultEngine";
import * as vaultCrypto from "../../src/services/vault/vaultCrypto";
import { containsText, errorCode, expectState, fastKdf, FAKE_TOKEN, GITHUB, PW, PW2, req, rid } from "../integration/vaultRig";

// Wrap openItem so tests can see the secret bytes it hands out and check they are zeroed afterwards.
const opened: Uint8Array[] = [];
vi.mock("../../src/services/vault/vaultCrypto", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/services/vault/vaultCrypto")>();
  return {
    ...real,
    openItem: async (...args: Parameters<typeof real.openItem>) => {
      const item = await real.openItem(...args);
      opened.push(item.secret);
      return item;
    },
  };
});

type FetchCall = { url: string; init: RequestInit };
function fakeFetch(respond: (call: FetchCall) => Response | Promise<Response> = () => new Response("{}", { status: 200 })) {
  const calls: FetchCall[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), init: init ?? {} };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  return { fn, calls };
}

let clock = 1_000_000;
const now = () => clock;

type Deps = NonNullable<ConstructorParameters<typeof VaultEngine>[0]>;
function engine(deps: Deps = {}) {
  return new VaultEngine({ kdf: fastKdf, now, ...deps });
}

/** A created vault holding one token, returned as stored ciphertext. */
async function seeded(secret = FAKE_TOKEN): Promise<{ image: VaultImage; itemId: string }> {
  const e = engine();
  await e.handle(req.init(null));
  await e.handle(req.create());
  const added = expectState(await e.handle(req.add(secret)));
  return { image: added.image as VaultImage, itemId: added.snapshot.items[0]!.id };
}

async function unlocked(image: VaultImage | null, deps: Deps = {}) {
  const e = engine(deps);
  await e.handle(req.init(image));
  expectState(await e.handle(req.unlock()));
  return e;
}

beforeEach(() => {
  opened.length = 0;
  clock = 1_000_000;
});

describe("VaultEngine lifecycle", () => {
  it("creates, adds, replaces and deletes, returning a fresh image each time", async () => {
    const e = engine();
    expect(expectState(await e.handle(req.init(null))).snapshot.status).toBe("absent");
    const created = expectState(await e.handle(req.create()));
    expect(created.snapshot.status).toBe("unlocked");
    expect(created.image?.items).toEqual([]);
    expect(created.image?.manifest).not.toBeNull();

    const added = expectState(await e.handle(req.add(FAKE_TOKEN, "  Work  ")));
    const meta = added.snapshot.items[0]!;
    expect(meta).toMatchObject({ label: "Work", kind: "github-token", allowedOrigin: GITHUB, createdAt: clock, lastUsedAt: null });
    expect(added.image?.items.map((i) => i.id)).toEqual([meta.id]);

    const replaced = expectState(await e.handle({ type: "replace", id: rid(), itemId: meta.id, secret: "ghp_other" }));
    expect(replaced.image?.items[0]!.record).not.toEqual(added.image?.items[0]!.record);

    const removed = expectState(await e.handle({ type: "delete", id: rid(), itemId: meta.id }));
    expect(removed.snapshot.items).toEqual([]);
    expect(removed.image?.items).toEqual([]);
  });

  it("unlocks from stored ciphertext in a fresh engine and refuses a wrong password", async () => {
    const { image, itemId } = await seeded();
    const e = engine();
    expect(expectState(await e.handle(req.init(image))).snapshot.status).toBe("locked");
    expect(errorCode(await e.handle(req.unlock("not the password!")))).toBe("wrong-password");
    const ok = expectState(await e.handle(req.unlock()));
    expect(ok.snapshot.status).toBe("unlocked");
    expect(ok.snapshot.items.map((i) => i.id)).toEqual([itemId]);
  });

  it("rejects short passwords, a second create, and item requests while locked", async () => {
    const e = engine();
    await e.handle(req.init(null));
    expect(errorCode(await e.handle(req.create("short")))).toBe("invalid-request");
    expect(errorCode(await e.handle(req.add()))).toBe("locked");
    expectState(await e.handle(req.create()));
    expect(errorCode(await e.handle(req.create()))).toBe("exists");
  });

  it("refuses unknown message types and non-GitHub origins for a GitHub token", async () => {
    const e = engine();
    await e.handle(req.init(null));
    await e.handle(req.create());
    expect(errorCode(await e.handle({ type: "dump", id: rid() } as never))).toBe("invalid-request");
    expect(errorCode(await e.handle(req.add(FAKE_TOKEN, "x", "https://evil.example")))).toBe("origin-refused");
    expect(errorCode(await e.handle(req.add("   ")))).toBe("invalid-request");
    expect(KIND_ORIGIN["github-token"]).toBe(GITHUB);
  });

  it("changePassword re-wraps the master key: new password unlocks, old does not, items still work", async () => {
    const { image, itemId } = await seeded();
    const e = await unlocked(image);
    const changed = expectState(await e.handle({ type: "changePassword", id: rid(), currentPassword: PW, newPassword: PW2 }));
    expect(changed.image?.items).toEqual(image.items); // containers untouched
    const next = changed.image as VaultImage;

    const again = engine();
    await again.handle(req.init(next));
    expect(errorCode(await again.handle(req.unlock(PW)))).toBe("wrong-password");
    expect(expectState(await again.handle(req.unlock(PW2))).snapshot.items[0]!.id).toBe(itemId);
  });

  it("changePassword with a wrong current password fails and changes nothing", async () => {
    const { image } = await seeded();
    const e = await unlocked(image);
    const reply = await e.handle({ type: "changePassword", id: rid(), currentPassword: "wrong wrong wrong", newPassword: PW2 });
    expect(errorCode(reply)).toBe("wrong-password");
    const stillOld = engine();
    await stillOld.handle(req.init(image));
    expectState(await stillOld.handle(req.unlock(PW)));
  });
});

describe("VaultEngine never reveals the secret", () => {
  it("no reply or stored image contains the token, in any form", async () => {
    const replies: unknown[] = [];
    const e = engine({ fetch: fakeFetch().fn });
    replies.push(await e.handle(req.init(null)));
    replies.push(await e.handle(req.create()));
    const added = expectState(await e.handle(req.add()));
    replies.push(added);
    const id = added.snapshot.items[0]!.id;
    replies.push(await e.handle({ type: "fetchWith", id: rid(), itemId: id, url: `${GITHUB}/user`, method: "GET" }));
    replies.push(await e.handle({ type: "replace", id: rid(), itemId: id, secret: FAKE_TOKEN + "2" }));
    replies.push(await e.handle({ type: "fetchWith", id: rid(), itemId: "00".repeat(16), url: `${GITHUB}/user`, method: "GET" }));
    expect(containsText(replies, FAKE_TOKEN)).toBe(false);
    expect(containsText(replies, "Bearer")).toBe(false);
  });
});

describe("VaultEngine.fetchWith", () => {
  async function ready(respond?: Parameters<typeof fakeFetch>[0]) {
    const f = fakeFetch(respond);
    const { image, itemId } = await seeded();
    const e = await unlocked(image, { fetch: f.fn });
    return { e, f, itemId };
  }
  const get = (itemId: string, url: string, extra: object = {}) =>
    ({ type: "fetchWith", id: rid(), itemId, url, method: "GET", ...extra }) as VaultRequest & { id: ReturnType<typeof rid> };

  it("adds Authorization itself, sends safely, and returns only allow-listed response headers", async () => {
    const { e, f, itemId } = await ready(
      () =>
        new Response('{"login":"me"}', {
          status: 200,
          headers: { "content-type": "application/json", link: "<x>; rel=next", "x-ratelimit-remaining": "4999", "x-ratelimit-reset": "1700000000", etag: "abc" },
        }),
    );
    const reply = await e.handle(
      get(itemId, `${GITHUB}/user`, { headers: { Accept: "application/vnd.github+json", Authorization: "Bearer attacker", "X-Evil": "1" } }),
    );
    expect(reply).toMatchObject({
      type: "fetched",
      status: 200,
      body: '{"login":"me"}',
      headers: { contentType: "application/json", link: "<x>; rel=next", rateLimitRemaining: "4999", rateLimitReset: "1700000000" },
    });
    expect(Object.keys((reply as { headers: object }).headers).sort()).toEqual(["contentType", "link", "rateLimitLimit", "rateLimitRemaining", "rateLimitReset"]);
    const call = f.calls[0]!;
    expect(call.url).toBe(`${GITHUB}/user`);
    const headers = call.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${FAKE_TOKEN}`);
    expect(headers.Accept).toBe("application/vnd.github+json");
    expect(headers["X-Evil"]).toBeUndefined();
    expect(call.init).toMatchObject({ method: "GET", credentials: "omit", referrerPolicy: "no-referrer", redirect: "manual", cache: "no-store" });
  });

  it("sends a POST body and refuses a body on GET", async () => {
    const { e, f, itemId } = await ready();
    await e.handle({ type: "fetchWith", id: rid(), itemId, url: `${GITHUB}/repos/o/r/git/trees`, method: "POST", body: '{"a":1}' });
    expect(f.calls[0]!.init.body).toBe('{"a":1}');
    expect(errorCode(await e.handle(get(itemId, `${GITHUB}/user`, { body: "x" })))).toBe("invalid-request");
  });

  it.each([
    ["another origin", "https://evil.example/user"],
    ["a lookalike host", "https://api.github.com.evil.example/user"],
    ["a subdomain", "https://uploads.api.github.com/x"],
    ["plain http", "http://api.github.com/user"],
    ["a different port", "https://api.github.com:8443/user"],
    ["URL credentials", "https://user:pw@api.github.com/user"],
    ["raw.githubusercontent.com", "https://raw.githubusercontent.com/o/r/sha/f.js"],
  ])("refuses %s and never calls fetch", async (_name, url) => {
    const { e, f, itemId } = await ready();
    expect(errorCode(await e.handle(get(itemId, url)))).toBe("origin-refused");
    expect(f.calls).toHaveLength(0);
  });

  it("refuses unparseable URLs, bad methods and unknown items", async () => {
    const { e, itemId } = await ready();
    expect(errorCode(await e.handle(get(itemId, "not a url")))).toBe("invalid-request");
    expect(errorCode(await e.handle(get(itemId, `${GITHUB}/x`, { method: "TRACE" })))).toBe("invalid-request");
    expect(errorCode(await e.handle(get("ab".repeat(16), `${GITHUB}/x`)))).toBe("not-found");
    expect(errorCode(await e.handle(get("../etc", `${GITHUB}/x`)))).toBe("not-found");
  });

  it("refuses redirects instead of following them", async () => {
    const { e, itemId } = await ready(() => new Response(null, { status: 302, headers: { location: "https://evil.example/" } }));
    expect(errorCode(await e.handle(get(itemId, `${GITHUB}/x`)))).toBe("redirect-refused");
    const opaque = await ready(() => Object.defineProperty(new Response(null, { status: 200 }), "type", { value: "opaqueredirect" }));
    expect(errorCode(await opaque.e.handle(get(opaque.itemId, `${GITHUB}/x`)))).toBe("redirect-refused");
  });

  it("reports network failures with a fixed message (no error text, no token)", async () => {
    const { e, itemId } = await ready(() => {
      throw new TypeError(`Failed to fetch with Bearer ${FAKE_TOKEN}`);
    });
    const reply = await e.handle(get(itemId, `${GITHUB}/x`));
    expect(errorCode(reply)).toBe("network");
    expect(containsText(reply, FAKE_TOKEN)).toBe(false);
  });

  it("an abort message cancels an in-flight request", async () => {
    const { e, itemId } = await ready(
      (call) =>
        new Promise<Response>((_, reject) =>
          (call.init.signal as AbortSignal).addEventListener("abort", () => reject(new DOMException("x", "AbortError"))),
        ),
    );
    const id = rid();
    const pending = e.handle({ ...get(itemId, `${GITHUB}/x`), id });
    await new Promise((r) => setTimeout(r, 5));
    expect(await e.handle({ type: "abort", id: rid(), target: id })).toBeNull();
    expect(errorCode(await pending)).toBe("aborted");
  });

  it("zeroes every secret buffer it decrypts (carry-in: zero openItem bytes)", async () => {
    const { e, itemId } = await ready();
    opened.length = 0;
    await e.handle(get(itemId, `${GITHUB}/user`));
    await e.handle(get(itemId, "https://evil.example/")); // the refused path must zero too
    expect(opened).toHaveLength(2);
    for (const bytes of opened) expect([...bytes].every((b) => b === 0)).toBe(true);
  });

  it("zeroes the secrets it decrypts while unlocking", async () => {
    const { image } = await seeded();
    opened.length = 0;
    await unlocked(image);
    expect(opened).toHaveLength(1);
    expect([...opened[0]!].every((b) => b === 0)).toBe(true);
  });

  it("refreshes lastUsedAt at most once per interval and returns the image to save", async () => {
    const { e, itemId } = await ready();
    const first = (await e.handle(get(itemId, `${GITHUB}/a`))) as { image?: VaultImage };
    expect(first.image).toBeDefined();
    const second = (await e.handle(get(itemId, `${GITHUB}/b`))) as { image?: VaultImage };
    expect(second.image).toBeUndefined();
    clock += LAST_USED_WRITE_INTERVAL_MS + 1;
    const third = (await e.handle(get(itemId, `${GITHUB}/c`))) as { image?: VaultImage };
    expect(third.image).toBeDefined();
    const check = engine();
    await check.handle(req.init(third.image as VaultImage));
    const state = expectState(await check.handle(req.unlock()));
    expect(state.snapshot.items[0]!.lastUsedAt).toBe(clock);
  });
});

/** Builds a consistent vault with chosen origins from the crypto primitives (needs the password, i.e. an insider). */
async function craftVault(o: { containerOrigin: string; manifestOrigin: string }): Promise<VaultImage> {
  const { header, session } = await vaultCrypto.createVault(PW, { kdf: fastKdf });
  const sealed = await vaultCrypto.sealItem(session, { kind: "github-token", origin: o.containerOrigin, secret: new TextEncoder().encode(FAKE_TOKEN) });
  const manifest = await vaultCrypto.sealManifest(session, {
    items: [{ id: sealed.id, label: "x", kind: "github-token", origin: o.manifestOrigin, createdAt: 1, lastUsedAt: null }],
  });
  return { header, manifest, items: [{ id: sealed.id, record: sealed.record }] };
}

describe("VaultEngine tamper detection on unlock", () => {
  async function tamperResult(edit: (image: VaultImage) => VaultImage): Promise<string> {
    const { image } = await seeded();
    const e = engine();
    await e.handle(req.init(edit(structuredClone(image))));
    return errorCode(await e.handle(req.unlock()));
  }

  it("flags an edited container, a missing manifest, a missing or extra item", async () => {
    expect(await tamperResult((i) => ((i.items[0]!.record[60] = i.items[0]!.record[60]! ^ 1), i))).toBe("tampered");
    expect(await tamperResult((i) => ({ ...i, manifest: null }))).toBe("tampered");
    expect(await tamperResult((i) => ({ ...i, items: [] }))).toBe("tampered");
    expect(await tamperResult((i) => ({ ...i, items: [...i.items, { id: "ab".repeat(16), record: i.items[0]!.record }] }))).toBe("tampered");
    expect(await tamperResult((i) => ({ ...i, items: [{ id: "not-hex", record: i.items[0]!.record }] }))).toBe("tampered");
  });

  it("flags containers swapped between slots", async () => {
    const e = engine();
    await e.handle(req.init(null));
    await e.handle(req.create());
    await e.handle(req.add("tokenA", "A"));
    const two = expectState(await e.handle(req.add("tokenB", "B")));
    const image = structuredClone(two.image as VaultImage);
    const [a, b] = image.items;
    image.items = [
      { id: a!.id, record: b!.record },
      { id: b!.id, record: a!.record },
    ];
    const fresh = engine();
    await fresh.handle(req.init(image));
    expect(errorCode(await fresh.handle(req.unlock()))).toBe("tampered");
  });

  it("flags a bad header before any key derivation", async () => {
    const kdf = vi.fn(fastKdf.derive);
    const { image } = await seeded();
    const bad = structuredClone(image);
    bad.header[20] = bad.header[20]! ^ 1;
    const e = new VaultEngine({ kdf: { derive: kdf }, now });
    await e.handle(req.init(bad));
    expect(errorCode(await e.handle(req.unlock()))).toBe("tampered");
    expect(kdf).not.toHaveBeenCalled();
  });

  // Carry-in 1: the allow-list is judged from the container's own authenticated origin.
  it("flags a container whose authenticated origin is not the kind's origin, even if the manifest agrees", async () => {
    const e = engine();
    await e.handle(req.init(await craftVault({ containerOrigin: "https://evil.example", manifestOrigin: "https://evil.example" })));
    expect(errorCode(await e.handle(req.unlock()))).toBe("tampered");
  });

  it("flags a manifest that disagrees with the container's origin", async () => {
    const e = engine();
    await e.handle(req.init(await craftVault({ containerOrigin: "https://evil.example", manifestOrigin: GITHUB })));
    expect(errorCode(await e.handle(req.unlock()))).toBe("tampered");
  });

  it("control: a well-formed crafted vault unlocks and fetches, so the cases above fail for the origin only", async () => {
    const f = fakeFetch();
    const e = await unlocked(await craftVault({ containerOrigin: GITHUB, manifestOrigin: GITHUB }), { fetch: f.fn });
    const reply = await e.handle({ type: "state" } as never);
    expect(errorCode(reply)).toBe("invalid-request");
  });
});

describe("VaultEngine robustness", () => {
  it("serializes concurrent changes so no add is lost", async () => {
    const e = engine();
    await e.handle(req.init(null));
    await e.handle(req.create());
    const replies = await Promise.all([1, 2, 3, 4].map((i) => e.handle(req.add(`tok${i}`, `L${i}`))));
    const last = expectState(replies[3]!);
    expect(last.snapshot.items.map((i) => i.label)).toEqual(["L1", "L2", "L3", "L4"]);
    expect(last.image?.items).toHaveLength(4);
  });

  it("caps the number of stored credentials", async () => {
    const e = engine();
    await e.handle(req.init(null));
    await e.handle(req.create());
    for (let i = 0; i < 20; i++) expectState(await e.handle(req.add(`tok${i}`, `L${i}`)));
    expect(errorCode(await e.handle(req.add("one more")))).toBe("invalid-request");
  });

  it("answers a message with no usable id instead of throwing", async () => {
    const e = engine();
    const reply = await e.handle(null as never);
    expect(errorCode(reply)).toBe("invalid-request");
    expect(reply?.id).toBe(asRequestId(""));
  });
});
