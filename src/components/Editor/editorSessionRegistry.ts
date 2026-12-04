import type { EditorSession } from "./EditorSession";

/**
 * Minimal accessor for the one shared `EditorSession`. `CodeMirrorEditor` registers
 * the session it creates; commands and toolbars read it from here. Framework-free,
 * and compatible with `useSyncExternalStore(subscribeEditorSession, getEditorSession)`.
 */
let current: EditorSession | null = null;
const listeners = new Set<() => void>();

export function getEditorSession(): EditorSession | null {
  return current;
}

export function setEditorSession(session: EditorSession | null): void {
  if (session === current) return;
  current = session;
  for (const listener of [...listeners]) listener();
}

export function subscribeEditorSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
