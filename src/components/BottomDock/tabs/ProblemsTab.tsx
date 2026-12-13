import { CircleAlert, Eye, EyeOff, Info, TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import { diagnosticsActions } from "../../../app/appStore";
import { useAppServices } from "../../../app/StoreContext";
import { useStoreSelector } from "../../../hooks/useStoreSelector";
import type { Diagnostic, DiagnosticCategory } from "../../../types/diagnostics";
import { ContextMenu, type ContextMenuEntry } from "../../ContextMenu/ContextMenu";
import { useContextMenu } from "../../ContextMenu/useContextMenu";
import styles from "../BottomDock.module.css";
import { groupProblems, locationText, SEVERITIES } from "./problemsModel";

const ICON_CLASS = { error: "iconError", warning: "iconWarning", information: "iconInfo" } as const;
const ICONS = { error: CircleAlert, warning: TriangleAlert, information: Info } as const;

function countOf(counts: { error: number; warning: number; info: number }, category: DiagnosticCategory): number {
  return category === "information" ? counts.info : counts[category];
}

/** Problems from the Compiler worker, filtered by severity and grouped by file. Tapping one opens and highlights it. */
export function ProblemsTab() {
  const { store, workspace } = useAppServices();
  const diagnostics = useStoreSelector((s) => s.diagnostics);
  const { items, hiddenItems, showHidden, filter, counts, status, error } = diagnostics;
  const hiddenIds = useMemo(() => new Set(hiddenItems.map((d) => d.id)), [hiddenItems]);
  const listed = useMemo(
    () =>
      showHidden && hiddenItems.length > 0
        ? [...items, ...hiddenItems].sort((a, b) => (a.startOffset ?? 0) - (b.startOffset ?? 0))
        : items,
    [items, hiddenItems, showHidden],
  );
  // Paths are read at render time: a rename re-runs analysis, which replaces `items`.
  const groups = useMemo(
    () => groupProblems(listed, filter, (id) => workspace.files.pathOf(id)),
    [listed, filter, workspace],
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
        {(hiddenItems.length > 0 || showHidden) && (
          <button
            type="button"
            aria-pressed={showHidden}
            className={`${styles.filter} ${styles.hiddenToggle} ${showHidden ? styles.filterOn : ""}`}
            onClick={() => diagnosticsActions.toggleShowHidden(store)}
          >
            {showHidden ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
            Show hidden ({hiddenItems.length})
          </button>
        )}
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
            {group.items.map((d) => (
              <ProblemRow key={d.id} d={d} hidden={hiddenIds.has(d.id)} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/**
 * One problem. Every problem has a context menu (right-click, long-press, Menu key / Shift+F10) to copy it; warnings can also be hidden;
 * a hidden warning, listed under "Show hidden", offers to show it again. Errors cannot be hidden.
 */
function ProblemRow({ d, hidden }: { d: Diagnostic; hidden: boolean }) {
  const { commands } = useAppServices();
  const menu = useContextMenu();
  const Icon = ICONS[d.category];
  const where = locationText(d);
  const hideable = d.category === "warning";
  const args = { diagnosticId: d.id };
  const copy: ContextMenuEntry = { kind: "item", id: "copy", label: "Copy", icon: "problems.copy", onSelect: () => void commands.execute("problems.copy", args) };
  const entries: ContextMenuEntry[] = hidden
    ? [
        copy,
        { kind: "item", id: "unhide", label: "Show this warning again", onSelect: () => void commands.execute("problems.unhideWarning", args) },
        { kind: "item", id: "unhideAll", label: "Show all hidden warnings", onSelect: () => void commands.execute("problems.unhideAll") },
      ]
    : !hideable
      ? [copy]
      : [
        copy,
        { kind: "item", id: "hide", label: "Hide this warning", onSelect: () => void commands.execute("problems.hideWarning", args) },
        ...(d.code !== undefined
          ? [
              {
                kind: "item" as const,
                id: "hideCode",
                label: `Hide all ${d.code} warnings`,
                onSelect: () => void commands.execute("problems.hideWarningCode", args),
              },
            ]
          : []),
      ];
  return (
    <li>
      <button
        type="button"
        className={`${styles.problem} ${hidden ? styles.problemHidden : ""}`}
        aria-label={`${hidden ? "hidden " : ""}${d.category}: ${d.message}${where !== "" ? `, line ${d.startLine}, column ${d.startColumn}` : ""}`}
        aria-haspopup="menu"
        // A long-press ends in a click on some browsers; the menu opening must not also navigate.
        onClick={() => {
          if (menu.position === null) void commands.execute("problems.goTo", { diagnosticId: d.id });
        }}
        {...menu.triggerProps}
      >
        <Icon size={18} aria-hidden="true" className={styles[ICON_CLASS[d.category]]} />
        <span className={styles.problemMessage}>{d.message}</span>
        <span className={styles.problemMeta}>
          {d.code !== undefined ? `${d.code} ` : ""}
          {where}
        </span>
      </button>
      <ContextMenu position={menu.position} entries={entries} label={hideable ? "Warning actions" : "Problem actions"} onClose={menu.close} />
    </li>
  );
}
