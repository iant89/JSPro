import { uiActions, vaultActions } from "./appStore";
import type { CommandRegistry } from "./commands";

/**
 * Credential vault commands. Menus, the mobile drawer and the TopBar indicator all dispatch these ids.
 * They never touch a password or token: the settings section and unlock dialog do that and call the client.
 */
export function registerVaultCommands(registry: CommandRegistry): void {
  registry.register({
    id: "vault.manage",
    title: "Credential Vault…",
    category: "View",
    when: (ctx) => ctx.vault !== undefined,
    run: ({ store }) => uiActions.openSettings(store, "security"),
  });
  registry.register({
    id: "vault.unlock",
    title: "Unlock Credential Vault…",
    category: "View",
    when: (ctx) => ctx.vault?.getSnapshot().status === "locked",
    run: ({ store }) => vaultActions.openDialog(store, "unlock"),
  });
  registry.register({
    id: "vault.lock",
    title: "Lock Credential Vault",
    category: "View",
    when: (ctx) => ctx.vault?.getSnapshot().status === "unlocked",
    run: ({ vault }) => vault?.lock(),
  });
}
