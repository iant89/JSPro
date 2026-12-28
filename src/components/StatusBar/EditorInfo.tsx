import { useSyncExternalStore } from "react";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { getEditorSession, subscribeEditorSession } from "../Editor/editorSessionRegistry";
import { languageForFileName } from "../../utils/fileLanguage";
import type { FileLanguage } from "../../types/project";
import styles from "./StatusBar.module.css";

const LANGUAGE_LABELS: Record<FileLanguage, string> = {
  javascript: "JavaScript",
  jsx: "JavaScript (JSX)",
  typescript: "TypeScript",
  tsx: "TypeScript (TSX)",
  json: "JSON",
  html: "HTML",
  css: "CSS",
  plaintext: "Plain text",
};

/** Not imported from Editor/languages: that module pulls every CodeMirror language into the entry chunk. */
function isScriptLanguage(language: FileLanguage): boolean {
  return language === "javascript" || language === "jsx" || language === "typescript" || language === "tsx";
}

export function languageLabel(language: FileLanguage): string {
  return LANGUAGE_LABELS[language];
}

/** "Ln 3, Col 14" of the main cursor, or nothing when no editor/file is active. */
export function CursorPosition() {
  const session = useSyncExternalStore(subscribeEditorSession, getEditorSession);
  const position = useSyncExternalStore(
    (listener) => (session === null ? () => undefined : session.subscribeCursor(listener)),
    () => session?.cursorPosition() ?? null,
  );
  if (position === null) return null;
  return (
    <span className={styles.item} data-testid="cursor-position">
      Ln {position.line}, Col {position.column}
    </span>
  );
}

/**
 * Language of the active file. Script files already show their analysis mode (which names the language),
 * so this is shown for HTML, CSS, JSON and plain text only.
 */
export function LanguageIndicator() {
  const { workspace } = useAppServices();
  const files = workspace.files;
  const activeFileId = useStoreSelector((s) => s.workspace.activeFileId);
  const name = useSyncExternalStore(
    (listener) => files.subscribe((event) => (event.type === "structure" ? listener() : undefined)),
    () => (activeFileId === null ? "" : (files.get(activeFileId)?.name ?? "")),
  );
  if (name === "") return null;
  const language = languageForFileName(name);
  if (isScriptLanguage(language)) return null;
  return (
    <span className={styles.item} data-testid="file-language">
      {languageLabel(language)}
    </span>
  );
}
