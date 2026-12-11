import { X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { dialogActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { filterQuickOpen, type QuickOpenEntry } from "../../services/quickOpen";
import type { FileId } from "../../types/ids";
import styles from "./LookupDialogs.module.css";

/** Open File… quick-open (P7-01). Lazy chunk. Opening goes through the `editor.openFile` command. */
export function OpenFileDialog() {
  const { store, commands, workspace } = useAppServices();
  const nodes = useStoreSelector((s) => s.projects.nodes);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const titleId = useId();
  const listId = useId();

  const entries = useMemo<QuickOpenEntry[]>(
    () =>
      nodes
        .filter((n) => n.kind === "file")
        .map((n) => ({ id: n.id, name: n.name, path: workspace.files.pathOf(n.id) ?? n.name })),
    [nodes, workspace],
  );
  const matches = useMemo(() => filterQuickOpen(entries, query), [entries, query]);
  const index = Math.min(active, Math.max(matches.length - 1, 0));
  const close = () => dialogActions.setOpenFileOpen(store, false);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    inputRef.current?.focus({ preventScroll: true });
    return () => {
      if (opener !== null && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    listRef.current?.children[index]?.scrollIntoView?.({ block: "nearest" });
  }, [index]);

  const choose = (id: string) => {
    close();
    void commands.execute("editor.openFile", { fileId: id as FileId });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive(matches.length === 0 ? 0 : (index + 1) % matches.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive(matches.length === 0 ? 0 : (index - 1 + matches.length) % matches.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const match = matches[index];
      if (match !== undefined) choose(match.id);
    }
  };

  return (
    <div className={styles.overlay} onKeyDown={onKeyDown}>
      <div className={styles.scrim} aria-hidden="true" onClick={close} />
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={styles.dialog}>
        <header className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            Open File
          </h2>
          <button type="button" className={styles.close} aria-label="Close" onClick={close}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className={styles.inputWrap}>
          <input
            ref={inputRef}
            className={styles.input}
            type="text"
            role="combobox"
            aria-label="Filter files"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={matches[index] !== undefined ? `${listId}-${index}` : undefined}
            value={query}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            placeholder="Type a file name"
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
          />
        </div>
        <ul id={listId} ref={listRef} role="listbox" aria-label="Files" className={`${styles.scroll} ${styles.list}`}>
          {matches.map((m, i) => (
            <li
              key={m.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === index}
              className={`${styles.option} ${i === index ? styles.active : ""}`}
              onClick={() => choose(m.id)}
            >
              <span className={styles.optionName}>{m.name}</span>
              {m.path !== m.name && <span className={styles.optionPath}>{m.path}</span>}
            </li>
          ))}
        </ul>
        {matches.length === 0 && <p className={styles.empty}>No matching files</p>}
      </div>
    </div>
  );
}
