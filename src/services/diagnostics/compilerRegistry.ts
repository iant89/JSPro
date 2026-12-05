import type { CompilerClient } from "./CompilerClient";

/**
 * The one shared Compiler client, set by `startDiagnostics`. Commands read it here so they
 * reuse the long-lived worker instead of starting another. Type-only import: no `typescript`.
 */
let current: CompilerClient | null = null;

export function getCompilerClient(): CompilerClient | null {
  return current;
}

export function setCompilerClient(client: CompilerClient | null): void {
  current = client;
}
