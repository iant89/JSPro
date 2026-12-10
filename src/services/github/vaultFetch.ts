import { GitHubError } from "./errors";

/**
 * A `fetch` for `GitHubClient` that sends requests through the credential vault's worker for one saved
 * token. The vault adds the Authorization header; no token string exists on this side. A vault failure
 * (locked, request refused) becomes a `GitHubError` carrying the vault's own plain-words message, so it
 * is not mistaken for a network problem. Cancellation passes through as an `AbortError`.
 */
export function vaultBackedFetch(vault: { fetchFor(itemId: string): typeof fetch }, itemId: string): typeof fetch {
  const inner = vault.fetchFor(itemId);
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      return await inner(input, init);
    } catch (e) {
      if (e instanceof Error && e.name === "VaultError") throw new GitHubError("unauthorized", e.message);
      throw e;
    }
  }) as typeof fetch;
}
