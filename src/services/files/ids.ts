export function newId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  // Insecure contexts have no randomUUID; this is only an identifier, not a secret.
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
