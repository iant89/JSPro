import type { VaultItemMeta, VaultSnapshot, VaultStatus } from "../../types/vault";
import type { Store } from "../createStore";

/** Dialogs the vault commands and TopBar indicator can open. */
export type VaultDialogKind = "unlock";

/** Credential vault state for the UI. Metadata only: no keys, passwords or secrets (see types/vault.ts). */
export interface VaultSlice {
  /** Which vault dialog is open (mounted lazily by VaultDialogMount); null = none. */
  dialog: VaultDialogKind | null;
  status: VaultStatus;
  /** Failed unlock attempts left, or null when no unlock is pending. */
  attemptsLeft: number | null;
  items: VaultItemMeta[];
}

export function createVaultSlice(): VaultSlice {
  return { dialog: null, status: "absent", attemptsLeft: null, items: [] };
}

type HasVault = { vault: VaultSlice };

export const vaultActions = {
  /** Replaces the vault view with a snapshot from the Vault worker. */
  setSnapshot: <S extends HasVault>(store: Store<S>, snapshot: VaultSnapshot): void =>
    store.setState((s) => ({
      ...s,
      // The unlock dialog closes itself when the vault stops being locked (unlocked, or erased: a toast says why).
      vault: {
        dialog: snapshot.status === "locked" ? s.vault.dialog : null,
        status: snapshot.status,
        attemptsLeft: snapshot.attemptsLeft,
        items: [...snapshot.items],
      },
    })),
  openDialog: <S extends HasVault>(store: Store<S>, dialog: VaultDialogKind): void =>
    store.setState((s) => (s.vault.dialog === dialog ? s : { ...s, vault: { ...s.vault, dialog } })),
  closeDialog: <S extends HasVault>(store: Store<S>): void =>
    store.setState((s) => (s.vault.dialog === null ? s : { ...s, vault: { ...s.vault, dialog: null } })),
  /** Sets the failed-attempt count shown on the unlock dialog. */
  setAttemptsLeft: <S extends HasVault>(store: Store<S>, attemptsLeft: number | null): void =>
    store.setState((s) => (s.vault.attemptsLeft === attemptsLeft ? s : { ...s, vault: { ...s.vault, attemptsLeft } })),
} as const;
