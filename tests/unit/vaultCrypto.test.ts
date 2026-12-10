// @vitest-environment node
import { describe, expect, it } from "vitest";
import { argon2idKdf, DEFAULT_KDF_PARAMS, KDF_CEILING, KDF_FLOOR, kdfParamsAllowed, type Kdf, type KdfParams } from "../../src/services/vault/kdf";
import {
  assertManifestMatches,
  changePassword,
  CONTAINER_BUCKET,
  createVault,
  HEADER_BYTES,
  openItem,
  openManifest,
  readVaultId,
  sealItem,
  sealManifest,
  unlockVault,
  VaultCryptoError,
  type ItemPlaintext,
  type VaultManifest,
} from "../../src/services/vault/vaultCrypto";

/** Fast deterministic stand-in so loops over every byte stay quick. Real Argon2id has its own test below. */
const fastKdf: Kdf = {
  async derive(password, salt) {
    const input = new Uint8Array(password.length + salt.length);
    input.set(password);
    input.set(salt, password.length);
    return new Uint8Array(await crypto.subtle.digest("SHA-256", input));
  },
};
const opts = { kdf: fastKdf };
const PW = "correct horse battery staple";
const FAKE_TOKEN = "ghp_FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE0000";
const enc = new TextEncoder();
const item = (secret = FAKE_TOKEN): ItemPlaintext => ({ kind: "github-token", origin: "https://api.github.com", secret: enc.encode(secret) });

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (e instanceof VaultCryptoError) return e.code;
    throw e;
  }
}

describe("kdf params", () => {
  it("accepts defaults and the floor, rejects below floor, above ceiling and non-integers", () => {
    expect(kdfParamsAllowed(DEFAULT_KDF_PARAMS)).toBe(true);
    expect(kdfParamsAllowed({ ...DEFAULT_KDF_PARAMS, ...KDF_FLOOR })).toBe(true);
    expect(kdfParamsAllowed({ ...DEFAULT_KDF_PARAMS, memoryKiB: KDF_FLOOR.memoryKiB - 1 })).toBe(false);
    expect(kdfParamsAllowed({ ...DEFAULT_KDF_PARAMS, iterations: 1 })).toBe(false);
    expect(kdfParamsAllowed({ ...DEFAULT_KDF_PARAMS, parallelism: 0 })).toBe(false);
    expect(kdfParamsAllowed({ ...DEFAULT_KDF_PARAMS, memoryKiB: KDF_CEILING.memoryKiB + 1 })).toBe(false);
    expect(kdfParamsAllowed({ ...DEFAULT_KDF_PARAMS, iterations: 2.5 })).toBe(false);
  });

  it("runs real Argon2id at the default cost and reports the time", async () => {
    const t0 = performance.now();
    const { header, session } = await createVault(PW);
    const createMs = performance.now() - t0;
    const t1 = performance.now();
    await unlockVault(PW, header);
    const unlockMs = performance.now() - t1;
    console.info(`Argon2id m=64MiB t=3 p=1 on Node: create ${createMs.toFixed(0)} ms, unlock ${unlockMs.toFixed(0)} ms`);
    expect(await code(unlockVault("wrong password!", header))).toBe("wrong-password");
    expect(session.vaultId).toMatch(/^[0-9a-f]{32}$/);
    expect(await argon2idKdf.derive(enc.encode("a"), new Uint8Array(16), { ...DEFAULT_KDF_PARAMS, ...KDF_FLOOR })).toHaveLength(32);
  }, 60_000);
});

describe("vault header", () => {
  it("round-trips and gives the same vault id", async () => {
    const { header, session } = await createVault(PW, opts);
    expect(header).toHaveLength(HEADER_BYTES);
    const again = await unlockVault(PW, header, opts);
    expect(again.vaultId).toBe(session.vaultId);
    expect(await readVaultId(header)).toBe(session.vaultId);
  });

  it("wrong password is wrong-password; empty password is a RangeError", async () => {
    const { header } = await createVault(PW, opts);
    expect(await code(unlockVault("not the password", header, opts))).toBe("wrong-password");
    await expect(unlockVault("", header, opts)).rejects.toBeInstanceOf(RangeError);
  });

  it("NFKC-normalises the password", async () => {
    const { header } = await createVault("café café café", opts);
    await unlockVault("café café café", header, opts);
  });

  it("flipping any bit of any header byte fails: tampered, except the wrapped master key which is wrong-password", async () => {
    const { header } = await createVault(PW, opts);
    // layout: wrapped master is bytes 67..115, but the checksum covers it, so edits there are caught first as tampered.
    for (let i = 0; i < header.length; i++) {
      const bad = header.slice();
      bad[i] = (bad[i] as number) ^ 0x01;
      expect(await code(unlockVault(PW, bad, opts)), `byte ${i}`).toBe("tampered");
    }
  });

  it("a wrapped key edited with a recomputed checksum is wrong-password (indistinguishable from wrong password)", async () => {
    const { header } = await createVault(PW, opts);
    const bad = header.slice();
    bad[70] = (bad[70] as number) ^ 0x01;
    const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", bad.subarray(0, HEADER_BYTES - 32)));
    bad.set(sum, HEADER_BYTES - 32);
    expect(await code(unlockVault(PW, bad, opts))).toBe("wrong-password");
  });

  it("truncated, extended and non-vault bytes are tampered", async () => {
    const { header } = await createVault(PW, opts);
    expect(await code(unlockVault(PW, header.slice(0, -1), opts))).toBe("tampered");
    expect(await code(unlockVault(PW, new Uint8Array([...header, 0]), opts))).toBe("tampered");
    expect(await code(unlockVault(PW, new Uint8Array(HEADER_BYTES), opts))).toBe("tampered");
  });

  it("KDF params below the floor, even with a valid checksum, are tampered and the KDF never runs", async () => {
    const { header } = await createVault(PW, opts);
    const view = (b: Uint8Array<ArrayBuffer>) => new DataView(b.buffer);
    const rechecksum = async (b: Uint8Array<ArrayBuffer>) => b.set(new Uint8Array(await crypto.subtle.digest("SHA-256", b.subarray(0, HEADER_BYTES - 32))), HEADER_BYTES - 32);
    let called = false;
    const spy: Kdf = { derive: async (...a) => ((called = true), fastKdf.derive(...a)) };
    const variants: Array<(b: Uint8Array<ArrayBuffer>) => void> = [
      (b) => view(b).setUint32(27, 1024, false), // memory 1 MiB
      (b) => view(b).setUint32(31, 1, false), // t = 1
      (b) => view(b).setUint32(35, 0, false), // p = 0
      (b) => view(b).setUint32(27, 0xffffffff, false), // absurd memory
      (b) => view(b).setUint32(31, 0xffffffff, false), // absurd time
    ];
    for (const edit of variants) {
      const bad = header.slice();
      edit(bad);
      await rechecksum(bad);
      expect(await code(unlockVault(PW, bad, { kdf: spy }))).toBe("tampered");
    }
    expect(called).toBe(false);
  });

  it("createVault rejects out-of-range params as a RangeError", async () => {
    const weak: KdfParams = { ...DEFAULT_KDF_PARAMS, iterations: 1 };
    await expect(createVault(PW, { ...opts, params: weak })).rejects.toBeInstanceOf(RangeError);
  });

  it("unwrapped keys are not extractable", async () => {
    const { session } = await createVault(PW, opts);
    for (const key of [session.itemWrapKey, session.manifestKey]) {
      expect(key.extractable).toBe(false);
      await expect(crypto.subtle.exportKey("raw", key)).rejects.toThrow();
    }
  });
});

describe("credential containers", () => {
  it("round-trips secret, origin and kind", async () => {
    const { session } = await createVault(PW, opts);
    const { id, record } = await sealItem(session, item());
    const opened = await openItem(session, id, record);
    expect(new TextDecoder().decode(opened.secret)).toBe(FAKE_TOKEN);
    expect(opened.origin).toBe("https://api.github.com");
    expect(opened.kind).toBe("github-token");
  });

  it("the ciphertext does not contain the plaintext, the magic or the origin", async () => {
    const { session } = await createVault(PW, opts);
    const { record } = await sealItem(session, item());
    const text = new TextDecoder("latin1").decode(record);
    expect(text).not.toContain(FAKE_TOKEN);
    expect(text).not.toContain("JSPROVLT");
    expect(text).not.toContain("api.github.com");
  });

  it("padding hides length: different secret lengths give equal-size records, bucket boundaries step by 512", async () => {
    const { session } = await createVault(PW, opts);
    const a = await sealItem(session, item("x".repeat(10)));
    const b = await sealItem(session, item("y".repeat(200)));
    expect(a.record.length).toBe(b.record.length);
    const c = await sealItem(session, item("z".repeat(CONTAINER_BUCKET)));
    expect(c.record.length - a.record.length).toBe(CONTAINER_BUCKET);
  });

  it("fresh IV and data key per seal: sealing the same item twice differs", async () => {
    const { session } = await createVault(PW, opts);
    const a = await sealItem(session, item(), "00".repeat(16));
    const b = await sealItem(session, item(), "00".repeat(16));
    expect(a.record).not.toEqual(b.record);
  });

  it("flipping any byte of a container is tampered", async () => {
    const { session } = await createVault(PW, opts);
    const { id, record } = await sealItem(session, item());
    for (let i = 0; i < record.length; i++) {
      const bad = record.slice();
      bad[i] = (bad[i] as number) ^ 0x80;
      expect(await code(openItem(session, id, bad)), `byte ${i}`).toBe("tampered");
    }
    expect(await code(openItem(session, id, record.slice(0, -1)))).toBe("tampered");
    expect(await code(openItem(session, id, record.slice(0, 10)))).toBe("tampered");
  });

  it("a container moved to another slot is tampered, even with its id bytes rewritten", async () => {
    const { session } = await createVault(PW, opts);
    const a = await sealItem(session, item());
    const b = await sealItem(session, item("ghp_other"));
    expect(await code(openItem(session, b.id, a.record))).toBe("tampered");
    const forged = a.record.slice();
    forged.set(b.record.subarray(0, 16), 0);
    expect(await code(openItem(session, b.id, forged))).toBe("tampered"); // AAD binds the real id
  });

  it("a container from another vault is tampered", async () => {
    const one = await createVault(PW, opts);
    const two = await createVault(PW, opts);
    const { id, record } = await sealItem(one.session, item());
    expect(await code(openItem(two.session, id, record))).toBe("tampered");
  });

  it("replacing in place keeps the id and opens with the new secret", async () => {
    const { session } = await createVault(PW, opts);
    const first = await sealItem(session, item());
    const second = await sealItem(session, item("ghp_new"), first.id);
    expect(second.id).toBe(first.id);
    expect(new TextDecoder().decode((await openItem(session, first.id, second.record)).secret)).toBe("ghp_new");
  });

  it("rejects unusable input with RangeError", async () => {
    const { session } = await createVault(PW, opts);
    await expect(sealItem(session, { ...item(), secret: new Uint8Array(0) })).rejects.toBeInstanceOf(RangeError);
    await expect(sealItem(session, { ...item(), origin: "" })).rejects.toBeInstanceOf(RangeError);
    await expect(sealItem(session, item(), "not-hex")).rejects.toBeInstanceOf(RangeError);
  });
});

describe("manifest", () => {
  const manifestFor = (ids: string[]): VaultManifest => ({
    items: ids.map((id, n) => ({ id, label: `Token ${n}`, kind: "github-token", origin: "https://api.github.com", createdAt: 1000 + n, lastUsedAt: n ? 2000 : null })),
  });

  it("round-trips, hides labels and pads to a bucket", async () => {
    const { session } = await createVault(PW, opts);
    const m = manifestFor(["a".repeat(32)]);
    const rec = await sealManifest(session, m);
    expect(await openManifest(session, rec)).toEqual(m);
    expect(new TextDecoder("latin1").decode(rec)).not.toContain("Token 0");
    const small = await sealManifest(session, manifestFor([]));
    expect(small.length).toBe(rec.length);
  });

  it("flipping any byte is tampered; another vault's manifest is tampered", async () => {
    const { session } = await createVault(PW, opts);
    const rec = await sealManifest(session, manifestFor(["a".repeat(32)]));
    for (let i = 0; i < rec.length; i++) {
      const bad = rec.slice();
      bad[i] = (bad[i] as number) ^ 0x01;
      expect(await code(openManifest(session, bad)), `byte ${i}`).toBe("tampered");
    }
    const other = await createVault(PW, opts);
    expect(await code(openManifest(other.session, rec))).toBe("tampered");
  });

  it("assertManifestMatches flags missing, extra and duplicate items", () => {
    const m = manifestFor(["a".repeat(32), "b".repeat(32)]);
    expect(() => assertManifestMatches(m, ["b".repeat(32), "a".repeat(32)])).not.toThrow();
    for (const stored of [["a".repeat(32)], ["a".repeat(32), "b".repeat(32), "c".repeat(32)], ["a".repeat(32), "c".repeat(32)], ["a".repeat(32), "a".repeat(32)]]) {
      expect(() => assertManifestMatches(m, stored)).toThrow(VaultCryptoError);
    }
  });
});

describe("change password", () => {
  it("re-wraps the master secret: old password stops working, items and manifest still open", async () => {
    const { header, session } = await createVault(PW, opts);
    const sealed = await sealItem(session, item());
    const manifest = await sealManifest(session, { items: [] });
    const next = await changePassword(header, PW, "a brand new passphrase", opts);
    expect(next).not.toEqual(header);
    expect(await code(unlockVault(PW, next, opts))).toBe("wrong-password");
    const again = await unlockVault("a brand new passphrase", next, opts);
    expect(new TextDecoder().decode((await openItem(again, sealed.id, sealed.record)).secret)).toBe(FAKE_TOKEN);
    expect(await openManifest(again, manifest)).toEqual({ items: [] });
  });

  it("wrong old password is wrong-password and a tampered header is tampered", async () => {
    const { header } = await createVault(PW, opts);
    expect(await code(changePassword(header, "nope nope nope", "x".repeat(12), opts))).toBe("wrong-password");
    const bad = header.slice();
    bad[0] = (bad[0] as number) ^ 1;
    expect(await code(changePassword(bad, PW, "x".repeat(12), opts))).toBe("tampered");
  });
});

describe("error hygiene", () => {
  it("error messages are fixed strings that never contain the password or secret", async () => {
    const { header } = await createVault(PW, opts);
    try {
      await unlockVault("hunter2 hunter2", header, opts);
    } catch (e) {
      expect(String((e as Error).message)).not.toContain("hunter2");
      expect((e as Error).message).toBe("Wrong vault password.");
    }
  });
});
