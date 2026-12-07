import { useEffect, useRef } from "react";
import { diagnosticsActions, statementsActions } from "../../app/appStore";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { useAppServices } from "../../app/StoreContext";
import { getCompilerClient } from "../../services/diagnostics/compilerRegistry";
import type { FileId } from "../../types/ids";
import type { DocumentSource } from "./documents";
import { EditorSession, type EditorOptions } from "./EditorSession";
import { setEditorSession } from "./editorSessionRegistry";
import styles from "./Editor.module.css";
import { EditorContextMenu } from "./EditorContextMenu";
import { useContextMenu } from "../ContextMenu/useContextMenu";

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
  const { workspace, store } = useAppServices();
  const problems = useStoreSelector((s) => s.diagnostics.items);
  const focus = useStoreSelector((s) => s.diagnostics.focus);
  const statementFocus = useStoreSelector((s) => s.statements.focus);
  const viewStates = workspace.viewStates;
  const breakpoints = workspace.breakpoints;
  const menu = useContextMenu();
  const hostRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<EditorSession | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    const session = new EditorSession(host, documents, optionsRef.current, viewStates, breakpoints, getCompilerClient);
    sessionRef.current = session;
    setEditorSession(session);
    return () => {
      setEditorSession(null);
      session.destroy();
      sessionRef.current = null;
    };
  }, [documents, viewStates, breakpoints]);

  useEffect(() => {
    sessionRef.current?.activate(fileId);
  }, [documents, fileId]);

  useEffect(() => {
    sessionRef.current?.setDiagnostics(problems);
  }, [documents, viewStates, problems]);

  useEffect(() => {
    const session = sessionRef.current;
    if (session === null || focus === null || focus.fileId !== fileId) return;
    session.revealProblem(focus.fileId, focus);
    diagnosticsActions.consumeFocus(store, focus.nonce);
  }, [documents, viewStates, focus, fileId, store]);

  useEffect(() => {
    const session = sessionRef.current;
    if (session === null || statementFocus === null || statementFocus.fileId !== fileId) return;
    session.revealStatement(statementFocus.fileId, statementFocus);
    statementsActions.consumeFocus(store, statementFocus.nonce);
  }, [documents, viewStates, statementFocus, fileId, store]);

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

  return (
    <>
      <div ref={hostRef} className={styles.host} data-testid="code-editor" {...menu.triggerProps} />
      <EditorContextMenu position={menu.position} onClose={menu.close} />
    </>
  );
}
