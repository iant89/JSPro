import { Trash2 } from "lucide-react";
import { Fragment, useLayoutEffect, useRef } from "react";
import { useAppServices } from "../../../app/StoreContext";
import { useStoreSelector } from "../../../hooks/useStoreSelector";
import type { ConsoleEntry } from "../../../types/execution";
import styles from "../BottomDock.module.css";
import { ValueNode } from "./ConsoleValue";
import { tableModel } from "./consoleModel";

const LEVEL_LABEL: Partial<Record<ConsoleEntry["level"], string>> = {
  warn: "Warning: ",
  error: "Error: ",
  info: "Info: ",
  debug: "Debug: ",
};

const NEAR_BOTTOM_PX = 24;

function Table({ entry }: { entry: ConsoleEntry }) {
  const model = tableModel(entry.args[0]);
  if (model === null) return null;
  return (
    <div className={styles.tableWrap} data-scroll-container>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">(index)</th>
            {model.columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
            {model.hasValues && <th scope="col">Value</th>}
          </tr>
        </thead>
        <tbody>
          {model.rows.map((row) => (
            <tr key={row.index}>
              <th scope="row">{row.index}</th>
              {row.cells.map((cell, i) => (
                <td key={i}>{cell === undefined ? "" : <ValueNode value={cell} nested />}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {model.truncated && <p className={styles.valueMore}>… more rows not shown</p>}
    </div>
  );
}

function EntryBody({ entry }: { entry: ConsoleEntry }) {
  if (entry.level === "table" && tableModel(entry.args[0]) !== null) {
    return (
      <>
        <Table entry={entry} />
        {entry.args.slice(1).map((a, i) => (
          <ValueNode key={i} value={a} />
        ))}
      </>
    );
  }
  if (entry.args.length === 0) return <span>{entry.label ?? ""}</span>;
  return (
    <>
      {entry.args.map((a, i) => (
        <Fragment key={i}>
          {i > 0 && " "}
          <ValueNode value={a} />
        </Fragment>
      ))}
    </>
  );
}

/** Console output of the last run(s): expandable values, grouped output, tables, errors. */
export function ConsoleTab() {
  const { commands } = useAppServices();
  const { entries, dropped } = useStoreSelector((s) => s.console);
  const preserve = useStoreSelector((s) => s.settings.preserveConsoleBetweenRuns);
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  // The dock panel scrolls; follow new output only while the reader is already at the bottom.
  useLayoutEffect(() => {
    const scroller = listRef.current?.closest<HTMLElement>("[data-scroll-container]");
    if (!scroller) return;
    const onScroll = () => {
      stick.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= NEAR_BOTTOM_PX;
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, []);
  useLayoutEffect(() => {
    const scroller = listRef.current?.closest<HTMLElement>("[data-scroll-container]");
    if (scroller && stick.current) scroller.scrollTop = scroller.scrollHeight;
  }, [entries]);

  const visible = entries.filter((e) => e.level !== "groupEnd");
  return (
    <div className={styles.console}>
      <div className={styles.consoleBar} role="toolbar" aria-label="Console actions">
        <button
          type="button"
          className={styles.filter}
          disabled={entries.length === 0 && dropped === 0}
          onClick={() => void commands.execute("console.clear")}
        >
          <Trash2 size={16} aria-hidden="true" /> Clear
        </button>
        <button
          type="button"
          className={`${styles.filter} ${preserve ? styles.filterOn : ""}`}
          aria-pressed={preserve}
          onClick={() => void commands.execute("console.togglePreserve")}
        >
          Keep between runs
        </button>
      </div>
      <div ref={listRef} role="log" aria-label="Console output" className={styles.consoleLog}>
        {dropped > 0 && <p className={styles.status}>{`${dropped} older ${dropped === 1 ? "entry was" : "entries were"} dropped to keep the Console fast.`}</p>}
        {visible.length === 0 && dropped === 0 && (
          <p className={styles.empty}>No console output yet. Run the project to see console output here.</p>
        )}
        {visible.map((entry, i) => {
          const prev = visible[i - 1];
          const newRun = prev !== undefined && prev.runId !== entry.runId;
          return (
            <Fragment key={entry.id}>
              {newRun && <hr className={styles.runDivider} aria-label="New run" />}
              <div
                className={`${styles.entry} ${styles[`level_${entry.level}`] ?? ""} ${entry.level === "group" ? styles.entryGroup : ""}`}
                style={{ paddingLeft: `calc(var(--space-2) + ${entry.depth * 16}px)` }}
                data-level={entry.level}
              >
                <span className={styles.srOnly}>{LEVEL_LABEL[entry.level] ?? ""}</span>
                <EntryBody entry={entry} />
              </div>
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
