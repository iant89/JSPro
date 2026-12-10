import type { AppStore } from "../../app/appStore";
import { vaultActions } from "../../app/appStore";
import type { PersistenceStore } from "../files/PersistenceStore";
import { VaultClient } from "./VaultClient";

/**
 * Creates the credential vault client over the persistence store, keeps the store's `vault` slice in step with
 * it, applies the vault settings, and reads the stored vault state (absent or locked).
 *
 * Only the client is built here. The Vault worker and `hash-wasm` load on first unlock or create (the client
 * starts the worker lazily), so neither is in the entry chunk. The slice holds metadata only.
 */
export function startVault(store: AppStore, db: PersistenceStore, options: { client?: VaultClient } = {}): { client: VaultClient; stop: () => void } {
  const client = options.client ?? new VaultClient({ store: db });
  const settings = () => store.getState().settings;
  client.setAttemptLimit(settings().vaultAttemptLimit);
  client.setAutoLockMinutes(settings().vaultAutoLockMinutes);

  const unsubscribeClient = client.subscribe(() => vaultActions.setSnapshot(store, client.getSnapshot()));
  let limit = settings().vaultAttemptLimit;
  let minutes = settings().vaultAutoLockMinutes;
  const unsubscribeSettings = store.subscribe(() => {
    const s = settings();
    if (s.vaultAttemptLimit !== limit) {
      limit = s.vaultAttemptLimit;
      client.setAttemptLimit(limit);
    }
    if (s.vaultAutoLockMinutes !== minutes) {
      minutes = s.vaultAutoLockMinutes;
      client.setAutoLockMinutes(minutes);
    }
  });

  // A failed read leaves the vault absent in the UI; storage failures are reported by the store itself.
  void client.load().catch(() => undefined);

  return {
    client,
    stop: () => {
      unsubscribeClient();
      unsubscribeSettings();
      client.dispose();
    },
  };
}
