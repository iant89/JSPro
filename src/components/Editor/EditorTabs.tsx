import { Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useAppServices } from "../../app/StoreContext";
import { useRovingFocus } from "../../hooks/useRovingFocus";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import type { FileId } from "../../types/ids";
import type { DocumentSource } from "./documents";
import styles from "./Editor.module.css";

/** Open-file tabs. An unsaved tab shows `*`. Every action goes through the command registry. */
export function EditorTabs({ source }: { source: DocumentSource }) {
  const { commands } = useAppServices();
  const openFileIds = useStoreSelector((s) => s.workspace.openFileIds);
  const activeFileId = useStoreSelector((s) => s.workspace.activeFileId);
  const dirtyFileIds = useStoreSelector((s) => s.workspace.dirtyFileIds);
  // Names come from the source; re-render when files are renamed or removed.
  useStoreSelector((s) => s.projects.nodes);

  const [pickerOpen, setPickerOpen] = useState(false);
  const closedFiles = source.list().filter((d) => !openFileIds.includes(d.id));

  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPickerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pickerOpen]);

  const activate = (fileId: FileId) => void commands.execute("editor.activateTab", { fileId });
  const close = (fileId: FileId) => void commands.execute("editor.closeTab", { fileId });

  // Arrow keys move between the open tabs (roving tabindex); Tab leaves the list.
  const tabIds = openFileIds.filter((id) => source.get(id) !== undefined);
  const activeDoc = activeFileId === null ? undefined : source.get(activeFileId);
  const roving = useRovingFocus(tabIds.length, activeFileId === null ? -1 : tabIds.indexOf(activeFileId), (i) => {
    const id = tabIds[i];
    if (id !== undefined) activate(id);
  });

  return (
    <div className={styles.tabBar}>
      {/* The tablist holds only tabs (ARIA). One close button after it closes the active tab, so Tab order stays simple. */}
      <div className={styles.tabs}>
        <div className={styles.tabList} role="tablist" aria-label="Open files">
          {tabIds.map((id, index) => {
            const doc = source.get(id)!;
            const selected = id === activeFileId;
            const dirty = dirtyFileIds.includes(id);
            return (
              <button
                key={id}
                type="button"
                role="tab"
                ref={roving.register(index)}
                aria-selected={selected}
                aria-label={dirty ? `${doc.name} (unsaved)` : doc.name}
                tabIndex={roving.tabIndex(index)}
                className={styles.tab}
                data-selected={selected}
                data-dirty={dirty}
                onClick={() => activate(id)}
                onKeyDown={(e) => roving.onKeyDown(e, index)}
              >
                {doc.name}
                {dirty ? (
                  <span className={styles.dirty} aria-hidden="true">
                    *
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
      {activeDoc !== undefined ? (
        <button
          type="button"
          className={`${styles.tabClose} ${styles.tabCloseInline}`}
          data-selected="true"
          aria-label={`Close ${activeDoc.name}`}
          onClick={() => close(activeDoc.id)}
        >
          <X size={16} aria-hidden="true" />
        </button>
      ) : null}
      <button
        type="button"
        className={styles.tabClose}
        aria-label="Open file"
        aria-expanded={pickerOpen}
        onClick={() => setPickerOpen((o) => !o)}
      >
        <Plus size={18} aria-hidden="true" />
      </button>
      {pickerOpen ? (
        <>
          <div className={styles.pickerScrim} aria-hidden="true" onClick={() => setPickerOpen(false)} />
          <ul className={styles.picker} aria-label="Files to open">
            {closedFiles.length === 0 ? <li className={styles.pickerEmpty}>All files are open.</li> : null}
            {closedFiles.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  className={styles.openFile}
                  onClick={() => {
                    setPickerOpen(false);
                    void commands.execute("editor.openFile", { fileId: d.id });
                  }}
                >
                  {d.name}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
