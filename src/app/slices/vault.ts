import type { VaultItemMeta, VaultSnapshot, VaultStatus } from "../../types/vault";
import type { Store } from "../createStore";

/** Credential vault state for the UI. Metadata only: no keys, passwords or secrets (see types/vault.ts). */
export interface VaultSlice {
  status: VaultStatus;
  /** Failed unlock attempts left, or null when no unlock is pending. */
  attemptsLeft: number | null;
  items: VaultItemMeta[];
}

export function createVaultSlice(): VaultSlice {
  return { status: "absent", attemptsLeft: null, items: [] };
}

type HasVault = { vault: VaultSlice };

export const vaultActions = {
  /** Replaces the vault view with a snapshot from the Vault worker. */
  setSnapshot: <S extends HasVault>(store: Store<S>, snapshot: VaultSnapshot): void =>
    store.setState((s) => ({
      ...s,
      vault: { status: snapshot.status, attemptsLeft: snapshot.attemptsLeft, items: [...snapshot.items] },
    })),
  /** Sets the failed-attempt count shown on the unlock dialog. */
  setAttemptsLeft: <S extends HasVault>(store: Store<S>, attemptsLeft: number | null): void =>
    store.setState((s) => (s.vault.attemptsLeft === attemptsLeft ? s : { ...s, vault: { ...s.vault, attemptsLeft } })),
} as const;
