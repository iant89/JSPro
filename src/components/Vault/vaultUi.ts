import { VaultError } from "../../services/vault/VaultClient";
import { VAULT_MIN_PASSWORD_LENGTH } from "../../types/vault";

/** The only origin a GitHub token may be sent to (the worker enforces it too). */
export const GITHUB_TOKEN_ORIGIN = "https://api.github.com";

/** A message safe to show: VaultError text never carries a password, token or key. */
export function vaultErrorMessage(e: unknown): string {
  if (e instanceof VaultError) return e.message;
  return "The credential vault could not save. Check that browser storage is available and try again.";
}

export type PasswordStrength = "too-short" | "fair" | "good" | "strong";

/** A simple length and variety hint, not a guarantee. The vault itself only enforces the minimum length. */
export function passwordStrength(password: string): PasswordStrength {
  if (password.length < VAULT_MIN_PASSWORD_LENGTH) return "too-short";
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  if (password.length >= 20 || (password.length >= 16 && classes >= 3)) return "strong";
  if (password.length >= 14 || classes >= 3) return "good";
  return "fair";
}

export const STRENGTH_TEXT: Readonly<Record<PasswordStrength, string>> = {
  "too-short": `Use at least ${VAULT_MIN_PASSWORD_LENGTH} characters. A few random words work well.`,
  fair: "Fair. Longer is stronger.",
  good: "Good.",
  strong: "Strong.",
};

export function formatWhen(ms: number | null): string {
  if (ms === null) return "Never";
  return new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
