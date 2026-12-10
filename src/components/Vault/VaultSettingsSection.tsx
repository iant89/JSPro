import { useId, useState, type FormEvent } from "react";
import { Lock, Plus, Trash2 } from "lucide-react";
import { settingsActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { useVault } from "../../hooks/useVault";
import type { VaultClient } from "../../services/vault/VaultClient";
import {
  VAULT_ATTEMPT_LIMIT_RANGE,
  VAULT_AUTO_LOCK_MINUTES_OPTIONS,
  VAULT_MIN_PASSWORD_LENGTH,
  type VaultItemMeta,
} from "../../types/vault";
import { VaultCreateForm, VaultThreatNotes, VaultUnlockForm } from "./VaultForms";
import { formatWhen, GITHUB_TOKEN_ORIGIN, passwordStrength, STRENGTH_TEXT, vaultErrorMessage } from "./vaultUi";
import styles from "./Vault.module.css";

const ATTEMPT_OPTIONS = Array.from(
  { length: VAULT_ATTEMPT_LIMIT_RANGE.max - VAULT_ATTEMPT_LIMIT_RANGE.min + 1 },
  (_, i) => VAULT_ATTEMPT_LIMIT_RANGE.min + i,
);

/**
 * Settings > Security: the credential vault. Absent: threat notes and create. Locked: unlock (and erase, for a
 * forgotten password). Unlocked: stored tokens (add, replace, delete), change password, lock now, erase.
 * Secrets live only in the inputs of this component and are cleared as soon as they are sent to the worker.
 */
export default function VaultSettingsSection() {
  const { client, snapshot } = useVault();
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  if (client === null) {
    return <p className={styles.hint}>The credential vault is not available in this session.</p>;
  }
  return (
    <div className={styles.form}>
      {snapshot.status === "absent" && (
        <>
          <p className={styles.hint}>Keep a GitHub token encrypted behind a password, so you can import and push without pasting it each time.</p>
          <VaultThreatNotes />
          {creating ? (
            <VaultCreateForm
              onCancel={() => setCreating(false)}
              onDone={() => {
                setCreating(false);
                setNotice("Credential vault created and unlocked.");
              }}
            />
          ) : (
            <button type="button" className={styles.primary} onClick={() => setCreating(true)}>
              Create a credential vault
            </button>
          )}
        </>
      )}
      {snapshot.status === "locked" && (
        <>
          <p className={styles.hint}>The vault is locked.</p>
          <VaultUnlockForm />
          <EraseControl client={client} label="Forgot the password? Erase vault" />
        </>
      )}
      {snapshot.status === "unlocked" && <UnlockedView client={client} items={snapshot.items} />}
      {snapshot.status !== "absent" && <VaultLimits />}
      {notice !== null && (
        <p className={styles.status} role="status">
          {notice}
        </p>
      )}
    </div>
  );
}

function UnlockedView({ client, items }: { client: VaultClient; items: VaultItemMeta[] }) {
  return (
    <>
      <div className={styles.buttons}>
        <button type="button" className={styles.button} onClick={() => client.lock()}>
          <Lock size={16} aria-hidden="true" />
          Lock now
        </button>
      </div>
      <h3 className={styles.subhead}>GITHUB TOKENS</h3>
      {items.length === 0 ? (
        <p className={styles.hint}>No tokens stored yet.</p>
      ) : (
        <ul className={styles.items} aria-label="Stored tokens">
          {items.map((item) => (
            <ItemRow key={item.id} client={client} item={item} />
          ))}
        </ul>
      )}
      <AddTokenForm client={client} />
      <ChangePasswordForm client={client} />
      <EraseControl client={client} label="Erase vault" />
    </>
  );
}

function ItemRow({ client, item }: { client: VaultClient; item: VaultItemMeta }) {
  const [mode, setMode] = useState<"idle" | "replace" | "delete">("idle");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      setSecret("");
      setMode("idle");
    } catch (e) {
      setError(vaultErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className={styles.item}>
      <span className={styles.itemTitle}>{item.label}</span>
      <p className={styles.itemMeta}>
        Sent only to {new URL(item.allowedOrigin).host}. Added {formatWhen(item.createdAt)}. Last used {formatWhen(item.lastUsedAt)}.
      </p>
      {mode === "replace" && (
        <form
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            if (secret.trim() !== "") void run(() => client.replace(item.id, secret.trim()));
          }}
        >
          <label htmlFor={id} className={styles.label}>
            New token for {item.label}
          </label>
          <input
            id={id}
            className={styles.input}
            type="password"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            value={secret}
            disabled={busy}
            onChange={(e) => setSecret(e.target.value)}
          />
          <div className={styles.buttons}>
            <button
              type="button"
              className={styles.button}
              disabled={busy}
              onClick={() => {
                setSecret("");
                setMode("idle");
              }}
            >
              Cancel
            </button>
            <button type="submit" className={styles.primary} disabled={busy || secret.trim() === ""}>
              Replace token
            </button>
          </div>
        </form>
      )}
      {mode === "delete" && (
        <div className={styles.confirm} role="alertdialog" aria-label={`Confirm delete ${item.label}`}>
          <p>Delete "{item.label}" from the vault? You will need to paste the token again to use it.</p>
          <div className={styles.buttons}>
            <button type="button" className={styles.button} autoFocus disabled={busy} onClick={() => setMode("idle")}>
              Cancel
            </button>
            <button type="button" className={styles.danger} disabled={busy} onClick={() => void run(() => client.remove(item.id))}>
              <Trash2 size={16} aria-hidden="true" />
              Delete token
            </button>
          </div>
        </div>
      )}
      {mode === "idle" && (
        <div className={styles.buttons}>
          <button type="button" className={styles.button} aria-label={`Replace ${item.label}`} onClick={() => setMode("replace")}>
            Replace
          </button>
          <button type="button" className={styles.danger} aria-label={`Delete ${item.label}`} onClick={() => setMode("delete")}>
            Delete
          </button>
        </div>
      )}
      {error !== null && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </li>
  );
}

function AddTokenForm({ client }: { client: VaultClient }) {
  const [label, setLabel] = useState("GitHub token");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const ids = { label: useId(), token: useId(), hint: useId() };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const token = secret.trim();
    if (token === "" || label.trim() === "" || busy) return;
    setBusy(true);
    setError(null);
    setAdded(false);
    try {
      await client.add({ label: label.trim(), kind: "github-token", allowedOrigin: GITHUB_TOKEN_ORIGIN, secret: token });
      setSecret("");
      setAdded(true);
    } catch (e) {
      setError(vaultErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={(e) => void submit(e)} aria-label="Add GitHub token">
      <h3 className={styles.subhead}>ADD A GITHUB TOKEN</h3>
      <div className={styles.field}>
        <label htmlFor={ids.label} className={styles.label}>
          Label
        </label>
        <input id={ids.label} className={styles.input} type="text" autoComplete="off" value={label} disabled={busy} onChange={(e) => setLabel(e.target.value)} />
      </div>
      <div className={styles.field}>
        <label htmlFor={ids.token} className={styles.label}>
          GitHub token
        </label>
        <input
          id={ids.token}
          className={styles.input}
          type="password"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={secret}
          disabled={busy}
          aria-describedby={ids.hint}
          onChange={(e) => setSecret(e.target.value)}
        />
        <p id={ids.hint} className={styles.hint}>
          Once saved, the token cannot be shown or copied again. It is only ever sent to api.github.com.
        </p>
      </div>
      {error !== null && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {added && (
        <p className={styles.status} role="status">
          Token saved to the vault.
        </p>
      )}
      <button type="submit" className={styles.primary} disabled={busy || secret.trim() === "" || label.trim() === ""}>
        <Plus size={16} aria-hidden="true" />
        Save token
      </button>
    </form>
  );
}

function ChangePasswordForm({ client }: { client: VaultClient }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const ids = { cur: useId(), next: useId(), confirm: useId(), hint: useId() };
  const mismatch = confirm !== "" && confirm !== next;
  const valid = current !== "" && next.length >= VAULT_MIN_PASSWORD_LENGTH && next === confirm;

  const reset = () => {
    setCurrent("");
    setNext("");
    setConfirm("");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      await client.changePassword(current, next);
      reset();
      setOpen(false);
      setDone(true);
    } catch (e) {
      setCurrent("");
      setError(vaultErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <>
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            setDone(false);
            setOpen(true);
          }}
        >
          Change password
        </button>
        {done && (
          <p className={styles.status} role="status">
            Password changed.
          </p>
        )}
      </>
    );
  }
  return (
    <form className={styles.form} onSubmit={(e) => void submit(e)} aria-label="Change vault password">
      <h3 className={styles.subhead}>CHANGE PASSWORD</h3>
      <div className={styles.field}>
        <label htmlFor={ids.cur} className={styles.label}>
          Current password
        </label>
        <input id={ids.cur} className={styles.input} type="password" autoComplete="current-password" value={current} disabled={busy} onChange={(e) => setCurrent(e.target.value)} />
      </div>
      <div className={styles.field}>
        <label htmlFor={ids.next} className={styles.label}>
          New password
        </label>
        <input id={ids.next} className={styles.input} type="password" autoComplete="new-password" value={next} disabled={busy} aria-describedby={ids.hint} onChange={(e) => setNext(e.target.value)} />
        <p id={ids.hint} className={styles.hint}>
          {STRENGTH_TEXT[passwordStrength(next)]}
        </p>
      </div>
      <div className={styles.field}>
        <label htmlFor={ids.confirm} className={styles.label}>
          Confirm new password
        </label>
        <input id={ids.confirm} className={styles.input} type="password" autoComplete="new-password" value={confirm} disabled={busy} aria-invalid={mismatch} onChange={(e) => setConfirm(e.target.value)} />
        {mismatch && <p className={styles.error}>The passwords do not match.</p>}
      </div>
      {error !== null && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.buttons}>
        <button
          type="button"
          className={styles.button}
          disabled={busy}
          onClick={() => {
            reset();
            setError(null);
            setOpen(false);
          }}
        >
          Cancel
        </button>
        <button type="submit" className={styles.primary} disabled={!valid || busy}>
          Change password
        </button>
      </div>
    </form>
  );
}

function EraseControl({ client, label }: { client: VaultClient; label: string }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!confirming) {
    return (
      <button type="button" className={styles.danger} onClick={() => setConfirming(true)}>
        <Trash2 size={16} aria-hidden="true" />
        {label}
      </button>
    );
  }
  return (
    <div className={styles.confirm} role="alertdialog" aria-label="Confirm erase credential vault">
      <p>Erase the credential vault and every token in it? This cannot be undone, and there is no recovery.</p>
      {error !== null && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.buttons}>
        <button type="button" className={styles.button} autoFocus disabled={busy} onClick={() => setConfirming(false)}>
          Cancel
        </button>
        <button
          type="button"
          className={styles.danger}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError(null);
            client
              .erase()
              .then(() => setConfirming(false))
              .catch((e: unknown) => setError(vaultErrorMessage(e)))
              .finally(() => setBusy(false));
          }}
        >
          <Trash2 size={16} aria-hidden="true" />
          Erase vault
        </button>
      </div>
    </div>
  );
}

function VaultLimits() {
  const { store } = useAppServices();
  const limit = useStoreSelector((s) => s.settings.vaultAttemptLimit);
  const minutes = useStoreSelector((s) => s.settings.vaultAutoLockMinutes);
  const ids = { limit: useId(), lock: useId() };
  return (
    <>
      <div className={styles.field}>
        <label htmlFor={ids.limit} className={styles.label}>
          Wrong passwords before the vault is erased
        </label>
        <select
          id={ids.limit}
          className={styles.select}
          value={limit}
          onChange={(e) => settingsActions.patch(store, { vaultAttemptLimit: Number(e.target.value) })}
        >
          {ATTEMPT_OPTIONS.map((n) => (
            <option key={n} value={n}>
              {n}
              {n === 5 ? " (default)" : ""}
            </option>
          ))}
        </select>
      </div>
      <div className={styles.field}>
        <label htmlFor={ids.lock} className={styles.label}>
          Lock automatically after
        </label>
        <select
          id={ids.lock}
          className={styles.select}
          value={minutes}
          onChange={(e) => settingsActions.patch(store, { vaultAutoLockMinutes: Number(e.target.value) as (typeof VAULT_AUTO_LOCK_MINUTES_OPTIONS)[number] })}
        >
          {VAULT_AUTO_LOCK_MINUTES_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {m} minutes idle{m === 15 ? " (default)" : ""}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}
