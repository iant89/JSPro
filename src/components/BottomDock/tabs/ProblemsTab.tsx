import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import { diagnosticsActions } from "../../../app/appStore";
import { useAppServices } from "../../../app/StoreContext";
import { useStoreSelector } from "../../../hooks/useStoreSelector";
import type { DiagnosticCategory } from "../../../types/diagnostics";
import styles from "../BottomDock.module.css";
import { groupProblems, locationText, SEVERITIES } from "./problemsModel";

const ICON_CLASS = { error: "iconError", warning: "iconWarning", information: "iconInfo" } as const;
const ICONS = { error: CircleAlert, warning: TriangleAlert, information: Info } as const;

function countOf(counts: { error: number; warning: number; info: number }, category: DiagnosticCategory): number {
  return category === "information" ? counts.info : counts[category];
}

/** Problems from the Compiler worker, filtered by severity and grouped by file. Tapping one opens and highlights it. */
export function ProblemsTab() {
  const { store, commands, workspace } = useAppServices();
  const diagnostics = useStoreSelector((s) => s.diagnostics);
  const { items, filter, counts, status, error } = diagnostics;
  // Paths are read at render time: a rename re-runs analysis, which replaces `items`.
  const groups = useMemo(
    () => groupProblems(items, filter, (id) => workspace.files.pathOf(id)),
    [items, filter, workspace],
  );
  const shown = groups.reduce((n, g) => n + g.items.length, 0);

  let statusText: string | null = null;
  if (status === "analyzing") statusText = items.length === 0 ? "Starting the compiler…" : "Updating…";
  else if (status === "error") statusText = `Analysis failed${error !== null ? `: ${error}` : ""}. Showing the last result.`;

  let empty: string | null = null;
  if (shown === 0) {
    if (items.length > 0) empty = "No problems match the selected severities.";
    else if (status === "ready") empty = "No problems found.";
    else if (status === "idle") empty = "Problems appear here after the first analysis.";
  }

  return (
    <div className={styles.problems}>
      <div className={styles.filters} role="group" aria-label="Filter by severity">
        {SEVERITIES.map(({ category, plural }) => {
          const Icon = ICONS[category];
          const on = filter[category];
          return (
            <button
              key={category}
              type="button"
              aria-pressed={on}
              className={`${styles.filter} ${on ? styles.filterOn : ""}`}
              onClick={() => diagnosticsActions.toggleSeverity(store, category)}
            >
              <Icon size={14} aria-hidden="true" className={styles[ICON_CLASS[category]]} />
              {plural} {countOf(counts, category)}
            </button>
          );
        })}
      </div>
      {statusText !== null && (
        <p className={styles.status} role="status">
          {statusText}
        </p>
      )}
      {empty !== null && <p className={styles.empty}>{empty}</p>}
      {groups.map((group) => (
        <section key={group.fileId} aria-label={group.path} className={styles.group}>
          <h3 className={styles.groupTitle}>
            {group.path} <span className={styles.groupCount}>({group.items.length})</span>
          </h3>
          <ul className={styles.problemList}>
            {group.items.map((d) => {
              const Icon = ICONS[d.category];
              const where = locationText(d);
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    className={styles.problem}
                    aria-label={`${d.category}: ${d.message}${where !== "" ? `, line ${d.startLine}, column ${d.startColumn}` : ""}`}
                    onClick={() => void commands.execute("problems.goTo", { diagnosticId: d.id })}
                  >
                    <Icon size={18} aria-hidden="true" className={styles[ICON_CLASS[d.category]]} />
                    <span className={styles.problemMessage}>{d.message}</span>
                    <span className={styles.problemMeta}>
                      {d.code !== undefined ? `${d.code} ` : ""}
                      {where}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
