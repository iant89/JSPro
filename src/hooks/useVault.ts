import { useSyncExternalStore } from "react";
import { useAppServices } from "../app/StoreContext";
import type { VaultClient } from "../services/vault/VaultClient";
import type { VaultSnapshot } from "../types/vault";

const ABSENT: VaultSnapshot = { status: "absent", attemptsLeft: null, items: [] };
const noopSubscribe = () => () => undefined;

/**
 * The credential vault client and its current snapshot (metadata only, never a secret).
 * `client` is null where the app was started without a vault (some tests); the snapshot is then "absent".
 */
export function useVault(): { client: VaultClient | null; snapshot: VaultSnapshot } {
  const { vault } = useAppServices();
  const client = vault ?? null;
  const snapshot = useSyncExternalStore(
    client === null ? noopSubscribe : client.subscribe,
    () => (client === null ? ABSENT : client.getSnapshot()),
    () => ABSENT,
  );
  return { client, snapshot };
}
