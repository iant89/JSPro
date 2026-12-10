import { useId, useRef, useState, type FormEvent } from "react";
import { KeyRound, LockOpen } from "lucide-react";
import { notificationActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useVault } from "../../hooks/useVault";
import { VaultError } from "../../services/vault/VaultClient";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { VAULT_MIN_PASSWORD_LENGTH } from "../../types/vault";
import { passwordStrength, STRENGTH_TEXT, vaultErrorMessage } from "./vaultUi";
import styles from "./Vault.module.css";

/** Plain-words limits of the vault, shown wherever a vault is created. */
export function VaultThreatNotes() {
  return (
    <ul className={styles.notes} aria-label="What the credential vault does and does not do">
      <li>Tokens are stored encrypted with your password, and can never be read back or copied out. JSPro can only send them to GitHub for you.</li>
      <li>This is not a hardware safe. While a token is in use it is briefly in memory, and someone who copies your browser data can guess passwords offline, so use a long password.</li>
      <li>Too many wrong passwords, or any sign of tampering, erases the vault.</li>
      <li>There is no way to recover a forgotten password. You would erase the vault and add your tokens again.</li>
    </ul>
  );
}

export interface VaultFormProps {
  onDone?: () => void;
  onCancel?: () => void;
}

/** Create a vault: password, confirmation, strength hint, acknowledgement. Leaves the new vault unlocked. */
export function VaultCreateForm({ onDone, onCancel }: VaultFormProps) {
  const { client } = useVault();
  const memory = useStoreSelector((s) => s.storage.mode === "memory");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = { pw: useId(), confirm: useId(), hint: useId(), ack: useId() };
  const strength = passwordStrength(password);
  const mismatch = confirm !== "" && confirm !== password;
  const valid = password.length >= VAULT_MIN_PASSWORD_LENGTH && password === confirm && understood && !memory;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (client === null || !valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      await client.create(password);
      setPassword("");
      setConfirm("");
      onDone?.();
    } catch (e) {
      setError(vaultErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={(e) => void submit(e)} aria-label="Create credential vault">
      {memory && (
        <p className={styles.warning} role="alert">
          Browser storage is unavailable, so a vault could not be kept. Reload with storage enabled to create one.
        </p>
      )}
      <div className={styles.field}>
        <label htmlFor={ids.pw} className={styles.label}>
          New vault password
        </label>
        <input
          id={ids.pw}
          className={styles.input}
          type="password"
          autoComplete="new-password"
          autoCapitalize="none"
          spellCheck={false}
          value={password}
          disabled={busy}
          aria-describedby={ids.hint}
          onChange={(e) => setPassword(e.target.value)}
        />
        <p id={ids.hint} className={styles.hint}>
          {STRENGTH_TEXT[strength]}
        </p>
      </div>
      <div className={styles.field}>
        <label htmlFor={ids.confirm} className={styles.label}>
          Confirm password
        </label>
        <input
          id={ids.confirm}
          className={styles.input}
          type="password"
          autoComplete="new-password"
          autoCapitalize="none"
          spellCheck={false}
          value={confirm}
          disabled={busy}
          aria-invalid={mismatch}
          onChange={(e) => setConfirm(e.target.value)}
        />
        {mismatch && <p className={styles.error}>The passwords do not match.</p>}
      </div>
      <label htmlFor={ids.ack} className={styles.checkRow}>
        <input id={ids.ack} type="checkbox" checked={understood} disabled={busy} onChange={(e) => setUnderstood(e.target.checked)} />
        I understand a forgotten password cannot be recovered.
      </label>
      {busy && <Working text="Creating the vault… this can take a few seconds on a phone." />}
      {error !== null && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.buttons}>
        {onCancel !== undefined && (
          <button type="button" className={styles.button} onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        )}
        <button type="submit" className={styles.primary} disabled={!valid || busy}>
          <KeyRound size={16} aria-hidden="true" />
          Create vault
        </button>
      </div>
    </form>
  );
}

/** Unlock the vault. Shows attempts left, progress while the key is derived, and why a vault was erased. */
export function VaultUnlockForm({ onDone, onCancel }: VaultFormProps) {
  const { client, snapshot } = useVault();
  const { store } = useAppServices();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const ids = { pw: useId(), attempts: useId() };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (client === null || password === "" || busy) return;
    setBusy(true);
    setError(null);
    try {
      await client.unlock(password);
      setPassword("");
      onDone?.();
    } catch (e) {
      setPassword("");
      if (e instanceof VaultError && (e.code === "tampered" || e.code === "erased")) {
        // The vault is gone: say so where it will still be seen after this form closes.
        notificationActions.push(store, "error", e.message);
        onDone?.();
        return;
      }
      setError(vaultErrorMessage(e));
      inputRef.current?.focus({ preventScroll: true });
    } finally {
      setBusy(false);
    }
  };

  const left = snapshot.attemptsLeft;
  return (
    <form className={styles.form} onSubmit={(e) => void submit(e)} aria-label="Unlock credential vault">
      <div className={styles.field}>
        <label htmlFor={ids.pw} className={styles.label}>
          Vault password
        </label>
        <input
          id={ids.pw}
          ref={inputRef}
          className={styles.input}
          type="password"
          autoComplete="current-password"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          value={password}
          disabled={busy}
          aria-describedby={ids.attempts}
          onChange={(e) => setPassword(e.target.value)}
        />
        {left !== null && (
          <p id={ids.attempts} className={styles.hint}>
            {left} {left === 1 ? "attempt" : "attempts"} left before the vault is erased.
          </p>
        )}
      </div>
      {busy && <Working text="Unlocking… checking your password takes a moment." />}
      {error !== null && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.buttons}>
        {onCancel !== undefined && (
          <button type="button" className={styles.button} onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        )}
        <button type="submit" className={styles.primary} disabled={password === "" || busy || snapshot.status !== "locked"}>
          <LockOpen size={16} aria-hidden="true" />
          Unlock
        </button>
      </div>
    </form>
  );
}

function Working({ text }: { text: string }) {
  return (
    <div role="status" aria-live="polite">
      <progress className={styles.progress} aria-label={text} />
      <p className={styles.hint}>{text}</p>
    </div>
  );
}

