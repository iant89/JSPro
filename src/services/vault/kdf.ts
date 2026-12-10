/**
 * Password → key-derivation for the credential vault.
 *
 * Argon2id (memory-hard) via `hash-wasm`, per decision D-F. WebCrypto has no Argon2, so the WASM is
 * loaded with a dynamic import: it is only ever fetched inside the Vault worker's chunk, never the entry.
 *
 * The cost parameters live in the vault header, so they are attacker-controlled input at unlock time.
 * `assertKdfParamsAllowed` enforces a floor (a downgraded header is treated as tampering) and a ceiling
 * (a header that demands absurd memory is also treated as tampering, rather than hanging the tab).
 */

/** Stored in the header. All fields are validated before any derivation runs. */
export interface KdfParams {
  readonly algorithm: "argon2id";
  /** Memory in KiB (hash-wasm and RFC 9106 use KiB). */
  readonly memoryKiB: number;
  readonly iterations: number;
  readonly parallelism: number;
}

export const KDF_SALT_BYTES = 16;
export const KDF_OUTPUT_BYTES = 32;

/** Defaults from the plan: m = 64 MiB, t = 3, p = 1. */
export const DEFAULT_KDF_PARAMS: KdfParams = {
  algorithm: "argon2id",
  memoryKiB: 64 * 1024,
  iterations: 3,
  parallelism: 1,
};

/** OWASP Password Storage Cheat Sheet minimum for Argon2id: m = 19 MiB, t = 2, p = 1. */
export const KDF_FLOOR = { memoryKiB: 19 * 1024, iterations: 2, parallelism: 1 } as const;

/** Upper bounds so a tampered header cannot make unlock allocate gigabytes or run for minutes. */
export const KDF_CEILING = { memoryKiB: 256 * 1024, iterations: 12, parallelism: 4 } as const;

/** True when the params are an integer triple inside [floor, ceiling]. */
export function kdfParamsAllowed(params: KdfParams): boolean {
  const { memoryKiB: m, iterations: t, parallelism: p } = params;
  return (
    params.algorithm === "argon2id" &&
    Number.isInteger(m) &&
    Number.isInteger(t) &&
    Number.isInteger(p) &&
    m >= KDF_FLOOR.memoryKiB &&
    m <= KDF_CEILING.memoryKiB &&
    t >= KDF_FLOOR.iterations &&
    t <= KDF_CEILING.iterations &&
    p >= KDF_FLOOR.parallelism &&
    p <= KDF_CEILING.parallelism
  );
}

/**
 * The seam between the crypto and the derivation. Production uses `argon2idKdf`; tests inject a fast
 * stand-in to loop over every byte of a header. The floor check is NOT part of the Kdf: vaultCrypto
 * applies it, so a stand-in cannot skip it.
 */
export interface Kdf {
  /** Returns `KDF_OUTPUT_BYTES` bytes. The caller zeroes the result after importing it as a key. */
  derive(password: Uint8Array, salt: Uint8Array, params: KdfParams): Promise<Uint8Array>;
}

export const argon2idKdf: Kdf = {
  async derive(password, salt, params) {
    const { argon2id } = await import("hash-wasm");
    return argon2id({
      password,
      salt,
      parallelism: params.parallelism,
      iterations: params.iterations,
      memorySize: params.memoryKiB,
      hashLength: KDF_OUTPUT_BYTES,
      outputType: "binary",
    });
  },
};
