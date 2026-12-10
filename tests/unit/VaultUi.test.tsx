import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppStore, createInitialState } from "../../src/app/appStore";
import { CommandRegistry, registerCoreCommands } from "../../src/app/commands";
import { AppServicesProvider } from "../../src/app/StoreContext";
import { SettingsDrawer } from "../../src/components/Settings/SettingsDrawer";
import { VaultDialogMount } from "../../src/components/Vault/VaultDialogMount";
import { VaultIndicator } from "../../src/components/Vault/VaultIndicator";
import { MemoryStore } from "../../src/services/files/MemoryStore";
import { startVault } from "../../src/services/vault/startVault";
import { VaultClient } from "../../src/services/vault/VaultClient";
import { LoopbackVaultWorker } from "../integration/loopbackVaultWorker";
import { FAKE_TOKEN, fastKdf, PW, PW2 } from "../integration/vaultRig";
import { createServices } from "./testUtils";

/**
 * jsdom's global `Uint8Array` is not Node's, but Node's `structuredClone` returns Node's. The vault code checks
 * `instanceof Uint8Array`, so under jsdom every clone would look tampered with. Real browsers have one realm.
 * This stand-in clones plain data and keeps byte arrays in the test's own realm.
 */
function realmSafeClone<T>(value: T): T {
  if (value instanceof Uint8Array || ArrayBuffer.isView(value)) return new Uint8Array(value as unknown as Uint8Array) as unknown as T;
  if (Array.isArray(value)) return value.map(realmSafeClone) as unknown as T;
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, realmSafeClone(v)])) as T;
  }
  return value;
}

const stops: Array<() => void> = [];
beforeEach(() => vi.stubGlobal("structuredClone", realmSafeClone));
afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  vi.unstubAllGlobals();
});

function setup(attemptLimit = 5) {
  const base = createServices();
  const store = createAppStore({ ...createInitialState(), settings: { ...createInitialState().settings, vaultAttemptLimit: attemptLimit } });
  const client = new VaultClient({
    store: new MemoryStore(),
    mirror: null,
    activityTarget: null,
    workerFactory: () => new LoopbackVaultWorker({ kdf: fastKdf }),
  });
  const started = startVault(store, new MemoryStore(), { client });
  stops.push(started.stop);
  const commands = new CommandRegistry({ store, workspace: base.workspace, vault: client });
  registerCoreCommands(commands);
  const view = render(
    <AppServicesProvider value={{ store, commands, workspace: base.workspace, vault: client }}>
      <VaultIndicator />
      <SettingsDrawer />
      <VaultDialogMount />
    </AppServicesProvider>,
  );
  return { store, commands, client, view };
}

async function openSettings(commands: CommandRegistry) {
  await act(async () => {
    await commands.execute("view.openSettings");
  });
  await screen.findByRole("heading", { name: "CREDENTIAL VAULT" });
}

async function createVault(user: ReturnType<typeof userEvent.setup>, password = PW) {
  await user.click(await screen.findByRole("button", { name: "Create a credential vault" }));
  await user.type(screen.getByLabelText("New vault password"), password);
  await user.type(screen.getByLabelText("Confirm password"), password);
  await user.click(screen.getByRole("checkbox"));
  await user.click(screen.getByRole("button", { name: "Create vault" }));
  await screen.findByRole("button", { name: "Lock now" });
}

async function addToken(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("GitHub token"), FAKE_TOKEN);
  await user.click(screen.getByRole("button", { name: "Save token" }));
  await screen.findByRole("list", { name: "Stored tokens" });
}

describe("credential vault UI", () => {
  it("hides the lock indicator while no vault exists and shows the create flow with the plain-words limits", async () => {
    const { commands } = setup();
    expect(screen.queryByRole("button", { name: /Credential vault/ })).toBeNull();
    await openSettings(commands);
    expect(await screen.findByText(/no way to recover a forgotten password/)).toBeInTheDocument();
    expect(screen.getByText(/not a hardware safe/)).toBeInTheDocument();
    expect(commands.isEnabled("vault.lock")).toBe(false);
    expect(commands.isEnabled("vault.unlock")).toBe(false);
  });

  it("creates a vault only with a long matching password and the acknowledgement", async () => {
    const user = userEvent.setup();
    const { commands } = setup();
    await openSettings(commands);
    await user.click(await screen.findByRole("button", { name: "Create a credential vault" }));
    const create = screen.getByRole("button", { name: "Create vault" });
    await user.type(screen.getByLabelText("New vault password"), "short");
    await user.type(screen.getByLabelText("Confirm password"), "short");
    await user.click(screen.getByRole("checkbox"));
    expect(create).toBeDisabled();
    expect(screen.getByText(/at least 12 characters/)).toBeInTheDocument();
    await user.clear(screen.getByLabelText("New vault password"));
    await user.type(screen.getByLabelText("New vault password"), PW);
    expect(screen.getByText("The passwords do not match.")).toBeInTheDocument();
    expect(create).toBeDisabled();
  });

  it("creates, adds a token that is never shown again, and mirrors metadata into the store", async () => {
    const user = userEvent.setup();
    const { commands, store } = setup();
    await openSettings(commands);
    await createVault(user);
    expect(store.getState().vault.status).toBe("unlocked");
    // Password fields were cleared after use.
    await addToken(user);
    expect(screen.getByText("GitHub token", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText(/Sent only to api\.github\.com/)).toBeInTheDocument();
    expect((screen.getByLabelText("GitHub token") as HTMLInputElement).value).toBe("");
    expect(document.body.innerHTML).not.toContain(FAKE_TOKEN);
    expect(document.body.textContent).not.toContain(FAKE_TOKEN);
    for (const input of document.querySelectorAll("input")) expect((input as HTMLInputElement).value).not.toContain(FAKE_TOKEN);
    expect(JSON.stringify(store.getState().vault)).not.toContain(FAKE_TOKEN);
    expect(store.getState().vault.items).toHaveLength(1);
  });

  it("locks from the indicator and unlocks through the dialog, showing the attempts left after a wrong password", async () => {
    const user = userEvent.setup();
    const { commands, store } = setup();
    await openSettings(commands);
    await createVault(user);
    await user.click(screen.getByRole("button", { name: "Credential vault unlocked. Lock now" }));
    expect(store.getState().vault.status).toBe("locked");
    expect(commands.isEnabled("vault.unlock")).toBe(true);

    await user.click(screen.getByRole("button", { name: "Credential vault locked. Unlock" }));
    const dialog = await screen.findByRole("dialog", { name: "Unlock credential vault" });
    await user.type(within(dialog).getByLabelText("Vault password"), "not the password!!");
    await user.click(within(dialog).getByRole("button", { name: "Unlock" }));
    expect(await within(dialog).findByText(/Wrong password. 4 attempts left/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Vault password")).toHaveValue("");

    await user.type(within(dialog).getByLabelText("Vault password"), PW);
    await user.click(within(dialog).getByRole("button", { name: "Unlock" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Unlock credential vault" })).toBeNull());
    expect(store.getState().vault.status).toBe("unlocked");
  });

  it("erases the vault at the attempt limit and says so", async () => {
    const user = userEvent.setup();
    const { commands, store } = setup(3);
    await openSettings(commands);
    await createVault(user);
    await act(async () => commands.execute("vault.lock"));
    const unlock = screen.getByLabelText("Vault password");
    for (let i = 0; i < 3; i++) {
      await user.type(unlock, "wrong password here");
      await user.click(screen.getByRole("button", { name: "Unlock" }));
      if (i < 2) await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(new RegExp(`${2 - i} attempt`)));
    }
    await waitFor(() => expect(store.getState().vault.status).toBe("absent"));
    expect(store.getState().notifications.items.some((n) => /erased/.test(n.message))).toBe(true);
    expect(screen.getByRole("button", { name: "Create a credential vault" })).toBeInTheDocument();
  });

  it("replaces a token, confirms before deleting one, and changes the password", async () => {
    const user = userEvent.setup();
    const { commands, client } = setup();
    await openSettings(commands);
    await createVault(user);
    await addToken(user);

    await user.click(screen.getByRole("button", { name: "Replace GitHub token" }));
    await user.type(screen.getByLabelText("New token for GitHub token"), "ghp_REPLACEMENTTOKEN0000000000000000000");
    await user.click(screen.getByRole("button", { name: "Replace token" }));
    await screen.findByRole("button", { name: "Replace GitHub token" });
    expect(document.body.innerHTML).not.toContain("ghp_REPLACEMENT");

    await user.click(screen.getByRole("button", { name: "Change password" }));
    await user.type(screen.getByLabelText("Current password"), PW);
    await user.type(screen.getByLabelText("New password"), PW2);
    await user.type(screen.getByLabelText("Confirm new password"), PW2);
    await user.click(within(screen.getByRole("form", { name: "Change vault password" })).getByRole("button", { name: "Change password" }));
    await screen.findByText("Password changed.");
    client.lock();
    await expect(client.unlock(PW)).rejects.toMatchObject({ code: "wrong-password" });
    await client.unlock(PW2);

    await user.click(await screen.findByRole("button", { name: "Delete GitHub token" }));
    const confirm = screen.getByRole("alertdialog", { name: /Confirm delete/ });
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(client.getSnapshot().items).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Delete GitHub token" }));
    await user.click(screen.getByRole("button", { name: "Delete token" }));
    await screen.findByText("No tokens stored yet.");
    expect(client.getSnapshot().items).toHaveLength(0);
  });

  it("erases only after confirmation", async () => {
    const user = userEvent.setup();
    const { commands, client } = setup();
    await openSettings(commands);
    await createVault(user);
    await user.click(screen.getByRole("button", { name: "Erase vault" }));
    await user.click(within(screen.getByRole("alertdialog", { name: "Confirm erase credential vault" })).getByRole("button", { name: "Cancel" }));
    expect(client.getSnapshot().status).toBe("unlocked");
    await user.click(screen.getByRole("button", { name: "Erase vault" }));
    await user.click(within(screen.getByRole("alertdialog", { name: "Confirm erase credential vault" })).getByRole("button", { name: "Erase vault" }));
    await waitFor(() => expect(client.getSnapshot().status).toBe("absent"));
  });

  it("applies the attempt-limit and auto-lock settings to the client", async () => {
    const user = userEvent.setup();
    const { commands, store } = setup();
    await openSettings(commands);
    await createVault(user);
    await user.selectOptions(screen.getByLabelText("Wrong passwords before the vault is erased"), "3");
    await user.selectOptions(screen.getByLabelText("Lock automatically after"), "30");
    expect(store.getState().settings.vaultAttemptLimit).toBe(3);
    expect(store.getState().settings.vaultAutoLockMinutes).toBe(30);
    await act(async () => commands.execute("vault.lock"));
    expect(store.getState().vault.attemptsLeft).toBe(3);
  });
});
