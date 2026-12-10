import { describe, expect, it } from "vitest";
import { createAppStore, gitActions, vaultActions } from "../../src/app/appStore";
import { createInitialState } from "../../src/app/appStore";
import { sanitizeSettings } from "../../src/services/settings/SettingsPersistence";
import { DEFAULT_SETTINGS } from "../../src/types/settings";
import type { VaultItemMeta, VaultSnapshot } from "../../src/types/vault";

const item: VaultItemMeta = {
  id: "item-1",
  label: "GitHub",
  kind: "github-token",
  allowedOrigin: "https://api.github.com",
  createdAt: 1,
  lastUsedAt: null,
};

describe("vault and git slices (P6C-01 scaffold)", () => {
  it("start absent and closed", () => {
    const state = createInitialState();
    expect(state.vault).toEqual({ dialog: null, status: "absent", attemptsLeft: null, items: [] });
    expect(state.git).toEqual({ pushDialogOpen: false });
  });

  it("setSnapshot copies metadata into the slice", () => {
    const store = createAppStore();
    const snapshot: VaultSnapshot = { status: "unlocked", attemptsLeft: null, items: [item] };
    vaultActions.setSnapshot(store, snapshot);
    expect(store.getState().vault.status).toBe("unlocked");
    expect(store.getState().vault.items).toEqual([item]);
    expect(store.getState().vault.items).not.toBe(snapshot.items);
  });

  it("setAttemptsLeft is a no-op when unchanged", () => {
    const store = createAppStore();
    vaultActions.setAttemptsLeft(store, 4);
    const before = store.getState();
    vaultActions.setAttemptsLeft(store, 4);
    expect(store.getState()).toBe(before);
    expect(store.getState().vault.attemptsLeft).toBe(4);
  });

  it("setPushDialogOpen toggles and ignores repeats", () => {
    const store = createAppStore();
    gitActions.setPushDialogOpen(store, true);
    expect(store.getState().git.pushDialogOpen).toBe(true);
    const before = store.getState();
    gitActions.setPushDialogOpen(store, true);
    expect(store.getState()).toBe(before);
  });
});

describe("vault settings validation", () => {
  it("defaults are 5 attempts and 15 minutes", () => {
    expect(DEFAULT_SETTINGS.vaultAttemptLimit).toBe(5);
    expect(DEFAULT_SETTINGS.vaultAutoLockMinutes).toBe(15);
    expect(sanitizeSettings({})).toMatchObject({ vaultAttemptLimit: 5, vaultAutoLockMinutes: 15 });
  });

  it("clamps the attempt limit to 3-10", () => {
    expect(sanitizeSettings({ vaultAttemptLimit: 1 }).vaultAttemptLimit).toBe(3);
    expect(sanitizeSettings({ vaultAttemptLimit: 99 }).vaultAttemptLimit).toBe(10);
    expect(sanitizeSettings({ vaultAttemptLimit: 7.4 }).vaultAttemptLimit).toBe(7);
    expect(sanitizeSettings({ vaultAttemptLimit: "x" }).vaultAttemptLimit).toBe(5);
  });

  it("accepts only 5, 15, 30 or 60 minutes for auto-lock", () => {
    expect(sanitizeSettings({ vaultAutoLockMinutes: 30 }).vaultAutoLockMinutes).toBe(30);
    expect(sanitizeSettings({ vaultAutoLockMinutes: 7 }).vaultAutoLockMinutes).toBe(15);
    expect(sanitizeSettings({ vaultAutoLockMinutes: "60" }).vaultAutoLockMinutes).toBe(15);
  });
});
