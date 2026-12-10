/// <reference lib="webworker" />
/**
 * The Vault worker (module worker, no `typescript`). Owns every key and every decryption; see vaultEngine.ts.
 * It is created by VaultClient when the vault is created or unlocked and terminated to lock, which drops
 * every key. Argon2id (hash-wasm) is imported lazily inside kdf.ts, so its WASM lives in this worker's chunk
 * and never in the main entry.
 */
import type { VaultRequest } from "../../types/protocol/vault";
import { VaultEngine } from "./vaultEngine";

const engine = new VaultEngine();

self.onmessage = (event: MessageEvent<VaultRequest>) => {
  void engine.handle(event.data).then((reply) => {
    if (reply !== null) self.postMessage(reply);
  });
};
