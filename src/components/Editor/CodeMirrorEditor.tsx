import { useEffect, useRef } from "react";
import { useAppServices } from "../../app/StoreContext";
import type { FileId } from "../../types/ids";
import type { DocumentSource } from "./documents";
import { EditorSession, type EditorOptions } from "./EditorSession";
import { setEditorSession } from "./editorSessionRegistry";
import styles from "./Editor.module.css";

interface Props {
  documents: DocumentSource;
  /** File to show. Its state is created on first use and kept for later. */
  fileId: FileId;
  options: EditorOptions;
  /** Files whose cached state should be dropped (closed tabs). */
  openFileIds: readonly FileId[];
}

/** Hosts the shared CodeMirror view. All editor behavior lives in `EditorSession`. */
export function CodeMirrorEditor({ documents, fileId, options, openFileIds }: Props) {
  const { workspace } = useAppServices();
  const viewStates = workspace.viewStates;
  const hostRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<EditorSession | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    const session = new EditorSession(host, documents, optionsRef.current, viewStates);
    sessionRef.current = session;
    setEditorSession(session);
    return () => {
      setEditorSession(null);
      session.destroy();
      sessionRef.current = null;
    };
  }, [documents, viewStates]);

  useEffect(() => {
    sessionRef.current?.activate(fileId);
  }, [documents, fileId]);

  useEffect(() => {
    sessionRef.current?.setOptions(options);
  }, [options.tabSize, options.lineWrapping, options.fontFamily]);

  useEffect(() => {
    const session = sessionRef.current;
    if (session === null) return;
    for (const id of session.cachedFileIds()) {
      if (id !== fileId && !openFileIds.includes(id)) session.discard(id);
    }
  }, [documents, fileId, openFileIds]);

  return <div ref={hostRef} className={styles.host} data-testid="code-editor" />;
}
