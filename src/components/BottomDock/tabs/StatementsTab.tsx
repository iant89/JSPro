import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { statementsOfFile } from "../../../app/slices/statements";
import { useAppServices } from "../../../app/StoreContext";
import { useStoreSelector } from "../../../hooks/useStoreSelector";
import styles from "../BottomDock.module.css";
import { CLASSIFICATION_TONE, kindLabel, rangeText } from "./statementsModel";

const TONE_CLASS = { ok: "toneOk", error: "toneError", warning: "toneWarning", unknown: "toneUnknown" } as const;

const NAV = [
  { id: "statements.first", label: "First", Icon: ChevronFirst },
  { id: "statements.previous", label: "Previous", Icon: ChevronLeft },
  { id: "statements.next", label: "Next", Icon: ChevronRight },
  { id: "statements.last", label: "Last", Icon: ChevronLast },
] as const;

/** Statements of the active file, from the TypeScript AST. Tap one to select and highlight it in the editor. */
export function StatementsTab() {
  const { commands } = useAppServices();
  const { items, activeId, version } = useStoreSelector((s) => s.statements);
  const activeFileId = useStoreSelector((s) => s.workspace.activeFileId);
  const diagnostics = useStoreSelector((s) => s.diagnostics.items);
  const status = useStoreSelector((s) => s.diagnostics.status);
  const list = useMemo(() => statementsOfFile(items, activeFileId), [items, activeFileId]);
  const active = list.find((s) => s.id === activeId);
  const activeIndex = active === undefined ? -1 : list.indexOf(active);
  const related = useMemo(() => {
    if (active === undefined) return [];
    const ids = new Set(active.diagnosticIds);
    return diagnostics.filter((d) => ids.has(d.id));
  }, [active, diagnostics]);

  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    // Keep the active statement visible in the list; only the list scrolls, never the nav pane.
    const el = listRef.current?.querySelector('[aria-current="true"]');
    if (el instanceof HTMLElement && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  let empty: string | null = null;
  if (list.length === 0) {
    if (activeFileId === null) empty = "Open a file to see its statements.";
    else if (version === 0) empty = status === "error" ? "Analysis failed, so there are no statements to show." : "Statements appear here after the first analysis.";
    else empty = "No statements found in this file. Only JavaScript and TypeScript files are analyzed.";
  }

  return (
    <div className={styles.statements}>
      <div className={styles.statementNav} role="group" aria-label="Statement navigation">
        {NAV.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={styles.navButton}
            disabled={!commands.isEnabled(id)}
            onClick={() => void commands.execute(id)}
          >
            <Icon size={18} aria-hidden="true" />
            {label}
          </button>
        ))}
        <span className={styles.statementPosition} role="status">
          {list.length === 0 ? "" : activeIndex < 0 ? `${list.length} statements` : `${activeIndex + 1} of ${list.length}`}
        </span>
      </div>
      {empty !== null && <p className={styles.empty}>{empty}</p>}
      {list.length > 0 && (
        <p className={styles.statementNote}>
          “Parsed Successfully” means the text parsed. It does not show the code runs correctly.
        </p>
      )}
      <ul ref={listRef} className={styles.problemList} aria-label="Statements">
        {list.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              className={`${styles.statement} ${s.id === activeId ? styles.statementActive : ""}`}
              style={{ paddingLeft: `calc(var(--space-2) + ${Math.min(s.depth, 6)} * 12px)` }}
              aria-current={s.id === activeId ? "true" : undefined}
              aria-label={`${kindLabel(s.kind)}, ${rangeText(s)}, ${s.classification}: ${s.preview}`}
              onClick={() => void commands.execute("statements.goTo", { statementId: s.id })}
            >
              <span className={styles.statementKind}>{kindLabel(s.kind)}</span>
              <span className={styles.statementPreview}>{s.preview}</span>
              <span className={styles.statementMeta}>{rangeText(s)}</span>
              <span className={`${styles.badge} ${styles[TONE_CLASS[CLASSIFICATION_TONE[s.classification]]]}`}>
                {s.classification}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {active !== undefined && related.length > 0 && (
        <section className={styles.group} aria-label="Statement diagnostics">
          <h3 className={styles.groupTitle}>
            Diagnostics in this statement <span className={styles.groupCount}>({related.length})</span>
          </h3>
          <ul className={styles.problemList}>
            {related.map((d) => (
              <li key={d.id} className={styles.statementDiagnostic}>
                <strong>{d.category}</strong>
                {d.code !== undefined ? ` ${d.code}` : ""}: {d.message}
                {d.startLine !== undefined ? ` (${d.startLine}:${d.startColumn})` : ""}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
