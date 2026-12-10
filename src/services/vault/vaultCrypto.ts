/**
 * Credential vault cryptography: pure functions over WebCrypto, no I/O, no storage, no UI.
 * Only the Vault worker (P6C-03) is meant to import this module.
 *
 * Key hierarchy
 *   password --NFKC, UTF-8--> Argon2id (kdf.ts, per-vault random salt) --> KEK (AES-GCM, non-extractable)
 *   KEK wraps (AES-GCM) a random 256-bit master secret held in the header.
 *   master --HKDF-SHA-256--> itemWrapKey (AES-KW) and manifestKey (AES-GCM), both non-extractable.
 *   Each credential has its own random 256-bit data key, wrapped by itemWrapKey (AES-KW), and its
 *   secret lives in one AES-256-GCM "container" sealed under that data key.
 *
 * Failure contract: every failure of a stored byte string is reported as a `VaultCryptoError` whose code
 * is `wrong-password` (the KEK could not open the wrapped master secret) or `tampered` (anything else).
 * Messages are fixed strings: they never contain the password, a secret, a key or ciphertext.
 * Passing an unusable argument (empty password, oversized secret) throws a plain RangeError instead:
 * that is a programming error, not a storage failure.
 *
 * Honest limits: the header checksum is an UNKEYED SHA-256. It tells corruption/edits apart from a wrong
 * password (so a damaged file does not burn password attempts); it is not a security boundary, since
 * anyone who can rewrite the header can rewrite the checksum. The security comes from AES-GCM and the
 * KDF cost. Rolling the whole vault back to an older complete copy is not detectable here.
 * JS cannot reliably wipe memory: buffers are zeroed after use, but strings and GC copies may remain.
 */
import { argon2idKdf, DEFAULT_KDF_PARAMS, KDF_OUTPUT_BYTES, KDF_SALT_BYTES, kdfParamsAllowed, type Kdf, type KdfParams } from "./kdf";

export type VaultCryptoErrorCode = "wrong-password" | "tampered";

export class VaultCryptoError extends Error {
  readonly code: VaultCryptoErrorCode;
  constructor(code: VaultCryptoErrorCode) {
    super(code === "wrong-password" ? "Wrong vault password." : "The credential vault was damaged or changed.");
    this.name = "VaultCryptoError";
    this.code = code;
  }
}

const tampered = (): VaultCryptoError => new VaultCryptoError("tampered");
const wrongPassword = (): VaultCryptoError => new VaultCryptoError("wrong-password");

// ---------------------------------------------------------------------------------------------------
// Formats
// ---------------------------------------------------------------------------------------------------

export const FORMAT_VERSION = 1;
const HEADER_MAGIC = "JSPROVHD";
/** The "magic header" inside every decrypted credential container. */
export const CONTAINER_MAGIC = "JSPROVLT";

export const VAULT_ID_BYTES = 16;
export const ITEM_ID_BYTES = 16;
const IV_BYTES = 12;
const GCM_TAG_BYTES = 16;
const MASTER_BYTES = 32;
const WRAPPED_MASTER_BYTES = MASTER_BYTES + GCM_TAG_BYTES;
const WRAPPED_DATA_KEY_BYTES = 32 + 8; // AES-KW adds 8 bytes
const KDF_ID_ARGON2ID = 1;

/** Container plaintext is zero-padded to a multiple of this, hiding the secret's length. */
export const CONTAINER_BUCKET = 512;
/** The manifest plaintext is padded with spaces to a multiple of this. */
export const MANIFEST_BUCKET = 1024;
export const MAX_SECRET_BYTES = 16 * 1024;
export const MAX_ORIGIN_BYTES = 255;
export const MAX_LABEL_CHARS = 100;

/** Credential kinds. 6C ships GitHub tokens only; the byte keeps adding a kind cheap. */
export type CredentialKind = "github-token";
const KIND_BYTE: Record<CredentialKind, number> = { "github-token": 1 };
const KIND_FROM_BYTE = new Map<number, CredentialKind>([[1, "github-token"]]);

// Header layout (fixed size, big-endian):
//   0 magic(8) | 8 version u16 | 10 vaultId(16) | 26 kdfId u8 | 27 memoryKiB u32 | 31 iterations u32
//   35 parallelism u32 | 39 salt(16) | 55 wrapIv(12) | 67 wrappedMaster(48) | 115 sha256(bytes 0..115)(32)
const OFF_VERSION = 8;
const OFF_ID = 10;
const OFF_KDF = 26;
const OFF_M = 27;
const OFF_T = 31;
const OFF_P = 35;
const OFF_SALT = 39;
const OFF_IV = OFF_SALT + KDF_SALT_BYTES;
const OFF_WRAPPED = OFF_IV + IV_BYTES;
const OFF_CHECKSUM = OFF_WRAPPED + WRAPPED_MASTER_BYTES;
export const HEADER_BYTES = OFF_CHECKSUM + 32;

// Container record layout: itemId(16) | wrappedDataKey(40) | iv(12) | ciphertext (bucketed plaintext + tag)
const REC_OFF_KEY = ITEM_ID_BYTES;
const REC_OFF_IV = REC_OFF_KEY + WRAPPED_DATA_KEY_BYTES;
const REC_OFF_CT = REC_OFF_IV + IV_BYTES;

// ---------------------------------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------------------------------

/** Opaque handle to an unlocked vault. Holds only non-extractable CryptoKeys. */
export interface VaultSession {
  readonly vaultId: string;
  readonly itemWrapKey: CryptoKey;
  readonly manifestKey: CryptoKey;
}

export interface VaultCryptoOptions {
  /** Defaults to Argon2id. Tests inject a fast stand-in; the floor check still applies. */
  readonly kdf?: Kdf;
}

export interface CreateVaultOptions extends VaultCryptoOptions {
  /** Defaults to `DEFAULT_KDF_PARAMS`. Must be inside the allowed range. */
  readonly params?: KdfParams;
}

export interface ItemPlaintext {
  readonly kind: CredentialKind;
  /** Exact origin the secret may be sent to, e.g. "https://api.github.com". */
  readonly origin: string;
  readonly secret: Uint8Array;
}

export interface ManifestItem {
  readonly id: string;
  readonly label: string;
  readonly kind: CredentialKind;
  readonly origin: string;
  readonly createdAt: number;
  readonly lastUsedAt: number | null;
}

export interface VaultManifest {
  readonly items: readonly ManifestItem[];
}

// ---------------------------------------------------------------------------------------------------
// Byte helpers
// ---------------------------------------------------------------------------------------------------

const encoder = new TextEncoder();
const strictDecoder = new TextDecoder("utf-8", { fatal: true });

function subtle(): SubtleCrypto {
  return globalThis.crypto.subtle;
}

function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function u16(n: number): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, n, false);
  return b;
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] as number) ^ (b[i] as number);
  return diff === 0;
}

function toHex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

const HEX_ID = /^[0-9a-f]{32}$/;

function fromHexId(hex: string): Uint8Array<ArrayBuffer> {
  if (!HEX_ID.test(hex)) throw new RangeError("Invalid id.");
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** A fresh random 128-bit id as 32 lowercase hex characters. */
export function newItemId(): string {
  return toHex(randomBytes(ITEM_ID_BYTES));
}

function passwordBytes(password: string): Uint8Array<ArrayBuffer> {
  if (password.length === 0) throw new RangeError("Password must not be empty.");
  // NFKC so the same typed password derives the same key regardless of how the keyboard composes it.
  return encoder.encode(password.normalize("NFKC"));
}

// ---------------------------------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------------------------------

async function deriveKek(kdf: Kdf, password: string, salt: Uint8Array, params: KdfParams): Promise<CryptoKey> {
  const pw = passwordBytes(password);
  let raw: Uint8Array | undefined;
  try {
    raw = await kdf.derive(pw, salt, params);
    if (raw.length !== KDF_OUTPUT_BYTES) throw new Error("KDF returned the wrong length.");
    return await subtle().importKey("raw", raw as Uint8Array<ArrayBuffer>, "AES-GCM", false, ["encrypt", "decrypt"]);
  } finally {
    pw.fill(0);
    raw?.fill(0);
  }
}

/** Takes ownership of `master` (zeroed here) and returns the two non-extractable working keys. */
async function sessionFromMaster(vaultId: Uint8Array<ArrayBuffer>, master: Uint8Array<ArrayBuffer>): Promise<VaultSession> {
  try {
    const base = await subtle().importKey("raw", master, "HKDF", false, ["deriveKey"]);
    const derive = (info: string, algorithm: AesKeyGenParams, usages: KeyUsage[]) =>
      subtle().deriveKey({ name: "HKDF", hash: "SHA-256", salt: vaultId, info: encoder.encode(info) }, base, algorithm, false, usages);
    const [itemWrapKey, manifestKey] = await Promise.all([
      derive("jspro-vault/item-wrap/v1", { name: "AES-KW", length: 256 }, ["wrapKey", "unwrapKey"]),
      derive("jspro-vault/manifest/v1", { name: "AES-GCM", length: 256 }, ["encrypt", "decrypt"]),
    ]);
    return { vaultId: toHex(vaultId), itemWrapKey, manifestKey };
  } finally {
    master.fill(0);
  }
}

// ---------------------------------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------------------------------

/** AAD for wrapping the master secret: vault id ‖ format version. */
function wrapAad(vaultId: Uint8Array): Uint8Array<ArrayBuffer> {
  return concat(vaultId, u16(FORMAT_VERSION));
}

async function checksum(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await subtle().digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
}

interface ParsedHeader {
  readonly vaultId: Uint8Array<ArrayBuffer>;
  readonly params: KdfParams;
  readonly salt: Uint8Array<ArrayBuffer>;
  readonly iv: Uint8Array<ArrayBuffer>;
  readonly wrapped: Uint8Array<ArrayBuffer>;
}

/** Schema, version, checksum and KDF-floor checks. Runs BEFORE the KDF, so tampering costs no derivation. */
async function parseHeader(header: Uint8Array): Promise<ParsedHeader> {
  if (!(header instanceof Uint8Array) || header.length !== HEADER_BYTES) throw tampered();
  if (strictAscii(header.subarray(0, 8)) !== HEADER_MAGIC) throw tampered();
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (view.getUint16(OFF_VERSION, false) !== FORMAT_VERSION) throw tampered();
  if (header[OFF_KDF] !== KDF_ID_ARGON2ID) throw tampered();
  const expected = await checksum(header.subarray(0, OFF_CHECKSUM));
  if (!equalBytes(expected, header.subarray(OFF_CHECKSUM))) throw tampered();
  const params: KdfParams = {
    algorithm: "argon2id",
    memoryKiB: view.getUint32(OFF_M, false),
    iterations: view.getUint32(OFF_T, false),
    parallelism: view.getUint32(OFF_P, false),
  };
  if (!kdfParamsAllowed(params)) throw tampered();
  return {
    vaultId: header.slice(OFF_ID, OFF_ID + VAULT_ID_BYTES),
    params,
    salt: header.slice(OFF_SALT, OFF_SALT + KDF_SALT_BYTES),
    iv: header.slice(OFF_IV, OFF_IV + IV_BYTES),
    wrapped: header.slice(OFF_WRAPPED, OFF_WRAPPED + WRAPPED_MASTER_BYTES),
  };
}

function strictAscii(b: Uint8Array): string {
  return String.fromCharCode(...b);
}

async function buildHeader(
  vaultId: Uint8Array,
  params: KdfParams,
  salt: Uint8Array,
  iv: Uint8Array,
  wrapped: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(HEADER_BYTES);
  const view = new DataView(out.buffer);
  out.set(encoder.encode(HEADER_MAGIC), 0);
  view.setUint16(OFF_VERSION, FORMAT_VERSION, false);
  out.set(vaultId, OFF_ID);
  out[OFF_KDF] = KDF_ID_ARGON2ID;
  view.setUint32(OFF_M, params.memoryKiB, false);
  view.setUint32(OFF_T, params.iterations, false);
  view.setUint32(OFF_P, params.parallelism, false);
  out.set(salt, OFF_SALT);
  out.set(iv, OFF_IV);
  out.set(wrapped, OFF_WRAPPED);
  out.set(await checksum(out.subarray(0, OFF_CHECKSUM)), OFF_CHECKSUM);
  return out;
}

async function wrapMaster(kek: CryptoKey, vaultId: Uint8Array, master: Uint8Array<ArrayBuffer>) {
  const iv = randomBytes(IV_BYTES);
  const wrapped = new Uint8Array(
    await subtle().encrypt({ name: "AES-GCM", iv, additionalData: wrapAad(vaultId) }, kek, master),
  );
  return { iv, wrapped };
}

/** Opens the wrapped master secret. A GCM failure means wrong password (or an edited wrapped key). */
async function unwrapMaster(kek: CryptoKey, parsed: ParsedHeader): Promise<Uint8Array<ArrayBuffer>> {
  let plain: ArrayBuffer;
  try {
    plain = await subtle().decrypt(
      { name: "AES-GCM", iv: parsed.iv, additionalData: wrapAad(parsed.vaultId) },
      kek,
      parsed.wrapped,
    );
  } catch {
    throw wrongPassword();
  }
  if (plain.byteLength !== MASTER_BYTES) throw tampered();
  return new Uint8Array(plain);
}

function resolveParams(options: CreateVaultOptions): KdfParams {
  const params = options.params ?? DEFAULT_KDF_PARAMS;
  if (!kdfParamsAllowed(params)) throw new RangeError("KDF parameters are outside the allowed range.");
  return params;
}

/** Creates a new vault: returns the header bytes to persist and the unlocked session. */
export async function createVault(
  password: string,
  options: CreateVaultOptions = {},
): Promise<{ header: Uint8Array; session: VaultSession }> {
  const kdf = options.kdf ?? argon2idKdf;
  const params = resolveParams(options);
  const vaultId = randomBytes(VAULT_ID_BYTES);
  const salt = randomBytes(KDF_SALT_BYTES);
  const master = randomBytes(MASTER_BYTES);
  const kek = await deriveKek(kdf, password, salt, params);
  const { iv, wrapped } = await wrapMaster(kek, vaultId, master);
  const header = await buildHeader(vaultId, params, salt, iv, wrapped);
  return { header, session: await sessionFromMaster(vaultId, master) };
}

/**
 * Unlocks a vault. Throws `tampered` for a malformed/edited/downgraded header (before any derivation) and
 * `wrong-password` when the wrapped master secret does not open.
 */
export async function unlockVault(
  password: string,
  header: Uint8Array,
  options: VaultCryptoOptions = {},
): Promise<VaultSession> {
  const parsed = await parseHeader(header);
  const kek = await deriveKek(options.kdf ?? argon2idKdf, password, parsed.salt, parsed.params);
  const master = await unwrapMaster(kek, parsed);
  return sessionFromMaster(parsed.vaultId, master);
}

/**
 * Re-wraps the master secret under a new password (new salt, new IV, current default params). Containers
 * and the manifest are untouched because they depend on the master secret, not on the password.
 */
export async function changePassword(
  header: Uint8Array,
  oldPassword: string,
  newPassword: string,
  options: CreateVaultOptions = {},
): Promise<Uint8Array> {
  const kdf = options.kdf ?? argon2idKdf;
  const parsed = await parseHeader(header);
  const newParams = resolveParams(options);
  const oldKek = await deriveKek(kdf, oldPassword, parsed.salt, parsed.params);
  const master = await unwrapMaster(oldKek, parsed);
  try {
    const salt = randomBytes(KDF_SALT_BYTES);
    const newKek = await deriveKek(kdf, newPassword, salt, newParams);
    const { iv, wrapped } = await wrapMaster(newKek, parsed.vaultId, master);
    return await buildHeader(parsed.vaultId, newParams, salt, iv, wrapped);
  } finally {
    master.fill(0);
  }
}

/** The vault id inside a header, after the same validation `unlockVault` does. Costs no derivation. */
export async function readVaultId(header: Uint8Array): Promise<string> {
  return toHex((await parseHeader(header)).vaultId);
}

// ---------------------------------------------------------------------------------------------------
// Credential containers
// ---------------------------------------------------------------------------------------------------

/** AAD for a container: vault id ‖ item id ‖ format version. */
function containerAad(vaultId: Uint8Array, itemId: Uint8Array): Uint8Array<ArrayBuffer> {
  return concat(vaultId, itemId, u16(FORMAT_VERSION));
}

function encodeContainerPlaintext(itemId: Uint8Array, item: ItemPlaintext): Uint8Array<ArrayBuffer> {
  const origin = encoder.encode(item.origin);
  if (origin.length === 0 || origin.length > MAX_ORIGIN_BYTES) throw new RangeError("Invalid origin length.");
  if (item.secret.length === 0 || item.secret.length > MAX_SECRET_BYTES) throw new RangeError("Invalid secret length.");
  const used = 8 + 2 + ITEM_ID_BYTES + 1 + 2 + origin.length + 4 + item.secret.length;
  const out = new Uint8Array(Math.ceil(used / CONTAINER_BUCKET) * CONTAINER_BUCKET); // zero padded
  const view = new DataView(out.buffer);
  let at = 0;
  out.set(encoder.encode(CONTAINER_MAGIC), at);
  at += 8;
  view.setUint16(at, FORMAT_VERSION, false);
  at += 2;
  out.set(itemId, at);
  at += ITEM_ID_BYTES;
  out[at++] = KIND_BYTE[item.kind];
  view.setUint16(at, origin.length, false);
  at += 2;
  out.set(origin, at);
  at += origin.length;
  view.setUint32(at, item.secret.length, false);
  at += 4;
  out.set(item.secret, at);
  return out;
}

/** Validates magic, version, item id, kind, lengths and zero padding. Anything off is tampering. */
function decodeContainerPlaintext(plain: Uint8Array, expectedItemId: Uint8Array): ItemPlaintext {
  const view = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
  const need = (at: number, n: number) => {
    if (at + n > plain.length) throw tampered();
  };
  let at = 0;
  need(at, 8 + 2 + ITEM_ID_BYTES + 1 + 2);
  if (strictAscii(plain.subarray(0, 8)) !== CONTAINER_MAGIC) throw tampered();
  at = 8;
  if (view.getUint16(at, false) !== FORMAT_VERSION) throw tampered();
  at += 2;
  if (!equalBytes(plain.subarray(at, at + ITEM_ID_BYTES), expectedItemId)) throw tampered();
  at += ITEM_ID_BYTES;
  const kind = KIND_FROM_BYTE.get(plain[at] as number);
  if (kind === undefined) throw tampered();
  at += 1;
  const originLen = view.getUint16(at, false);
  at += 2;
  if (originLen === 0 || originLen > MAX_ORIGIN_BYTES) throw tampered();
  need(at, originLen + 4);
  let origin: string;
  try {
    origin = strictDecoder.decode(plain.subarray(at, at + originLen));
  } catch {
    throw tampered();
  }
  at += originLen;
  const secretLen = view.getUint32(at, false);
  at += 4;
  if (secretLen === 0 || secretLen > MAX_SECRET_BYTES) throw tampered();
  need(at, secretLen);
  const secret = plain.slice(at, at + secretLen);
  at += secretLen;
  // Padding must be exactly the zero fill up to the smallest bucket boundary.
  if (plain.length !== Math.ceil(at / CONTAINER_BUCKET) * CONTAINER_BUCKET) throw tampered();
  for (let i = at; i < plain.length; i++) if (plain[i] !== 0) throw tampered();
  return { kind, origin, secret };
}

/**
 * Seals one credential into its own container with a fresh data key and IV. Pass `itemId` to replace an
 * existing item in place (new data key, new IV); omit it for a new item. Returns the record to persist.
 */
export async function sealItem(
  session: VaultSession,
  item: ItemPlaintext,
  itemId: string = newItemId(),
): Promise<{ id: string; record: Uint8Array }> {
  const idBytes = fromHexId(itemId);
  const plain = encodeContainerPlaintext(idBytes, item);
  try {
    const dataKey = await subtle().generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
    const iv = randomBytes(IV_BYTES);
    const ciphertext = new Uint8Array(
      await subtle().encrypt(
        { name: "AES-GCM", iv, additionalData: containerAad(fromHexId(session.vaultId), idBytes) },
        dataKey,
        plain,
      ),
    );
    const wrappedKey = new Uint8Array(await subtle().wrapKey("raw", dataKey, session.itemWrapKey, "AES-KW"));
    return { id: itemId, record: concat(idBytes, wrappedKey, iv, ciphertext) };
  } finally {
    plain.fill(0);
  }
}

/**
 * Opens a container and returns its secret as bytes the caller must zero after use. `expectedItemId` is
 * the slot the record was stored under; a record from another slot fails the AAD and id checks.
 */
export async function openItem(session: VaultSession, expectedItemId: string, record: Uint8Array): Promise<ItemPlaintext> {
  const idBytes = fromHexId(expectedItemId);
  const ctLen = record.length - REC_OFF_CT;
  if (ctLen < CONTAINER_BUCKET + GCM_TAG_BYTES || (ctLen - GCM_TAG_BYTES) % CONTAINER_BUCKET !== 0) throw tampered();
  if (!equalBytes(record.subarray(0, ITEM_ID_BYTES), idBytes)) throw tampered();
  let plain: Uint8Array | undefined;
  try {
    const dataKey = await subtle().unwrapKey(
      "raw",
      record.slice(REC_OFF_KEY, REC_OFF_IV),
      session.itemWrapKey,
      "AES-KW",
      { name: "AES-GCM" },
      false,
      ["decrypt"],
    );
    plain = new Uint8Array(
      await subtle().decrypt(
        {
          name: "AES-GCM",
          iv: record.slice(REC_OFF_IV, REC_OFF_CT),
          additionalData: containerAad(fromHexId(session.vaultId), idBytes),
        },
        dataKey,
        record.slice(REC_OFF_CT),
      ),
    );
  } catch {
    throw tampered();
  }
  try {
    return decodeContainerPlaintext(plain, idBytes);
  } finally {
    plain.fill(0);
  }
}

// ---------------------------------------------------------------------------------------------------
// Manifest
// ---------------------------------------------------------------------------------------------------

function manifestAad(vaultId: Uint8Array): Uint8Array<ArrayBuffer> {
  return concat(vaultId, encoder.encode("manifest"), u16(FORMAT_VERSION));
}

/** Seals the manifest (labels, kinds, origins, times) under the master-derived key. Record = iv ‖ ciphertext. */
export async function sealManifest(session: VaultSession, manifest: VaultManifest): Promise<Uint8Array> {
  const json = encoder.encode(JSON.stringify({ version: FORMAT_VERSION, items: manifest.items }));
  const padded = new Uint8Array(Math.ceil(json.length / MANIFEST_BUCKET) * MANIFEST_BUCKET).fill(0x20); // spaces
  padded.set(json);
  const iv = randomBytes(IV_BYTES);
  const ct = new Uint8Array(
    await subtle().encrypt(
      { name: "AES-GCM", iv, additionalData: manifestAad(fromHexId(session.vaultId)) },
      session.manifestKey,
      padded,
    ),
  );
  return concat(iv, ct);
}

export async function openManifest(session: VaultSession, record: Uint8Array): Promise<VaultManifest> {
  if (record.length < IV_BYTES + MANIFEST_BUCKET + GCM_TAG_BYTES || (record.length - IV_BYTES - GCM_TAG_BYTES) % MANIFEST_BUCKET !== 0) {
    throw tampered();
  }
  let parsed: unknown;
  try {
    const plain = new Uint8Array(
      await subtle().decrypt(
        { name: "AES-GCM", iv: record.slice(0, IV_BYTES), additionalData: manifestAad(fromHexId(session.vaultId)) },
        session.manifestKey,
        record.slice(IV_BYTES),
      ),
    );
    parsed = JSON.parse(strictDecoder.decode(plain));
  } catch {
    throw tampered();
  }
  return validateManifest(parsed);
}

function validateManifest(value: unknown): VaultManifest {
  if (typeof value !== "object" || value === null) throw tampered();
  const obj = value as Record<string, unknown>;
  if (obj.version !== FORMAT_VERSION || !Array.isArray(obj.items)) throw tampered();
  const seen = new Set<string>();
  const items: ManifestItem[] = [];
  for (const raw of obj.items as unknown[]) {
    if (typeof raw !== "object" || raw === null) throw tampered();
    const r = raw as Record<string, unknown>;
    const { id, label, kind, origin, createdAt, lastUsedAt } = r;
    if (typeof id !== "string" || !HEX_ID.test(id) || seen.has(id)) throw tampered();
    if (typeof label !== "string" || label.length === 0 || label.length > MAX_LABEL_CHARS) throw tampered();
    if (typeof kind !== "string" || !(kind in KIND_BYTE)) throw tampered();
    if (typeof origin !== "string" || origin.length === 0 || encoder.encode(origin).length > MAX_ORIGIN_BYTES) throw tampered();
    if (typeof createdAt !== "number" || !Number.isFinite(createdAt)) throw tampered();
    if (lastUsedAt !== null && (typeof lastUsedAt !== "number" || !Number.isFinite(lastUsedAt))) throw tampered();
    seen.add(id);
    items.push({ id, label, kind: kind as CredentialKind, origin, createdAt, lastUsedAt });
  }
  return { items };
}

/** The manifest and the stored containers must list exactly the same items; anything else is tampering. */
export function assertManifestMatches(manifest: VaultManifest, storedItemIds: readonly string[]): void {
  const stored = new Set(storedItemIds);
  if (stored.size !== storedItemIds.length || stored.size !== manifest.items.length) throw tampered();
  for (const item of manifest.items) if (!stored.has(item.id)) throw tampered();
}
