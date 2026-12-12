import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { loadChangelog } from "../../services/changelog/changelog";
import type { Changelog, ChangeType } from "../../types/changelog";
import styles from "./ChangelogSection.module.css";

const TYPE_LABEL: Record<ChangeType, string> = { added: "Added", changed: "Changed", removed: "Removed" };

type State = { status: "loading" } | { status: "error" } | { status: "ready"; changelog: Changelog };

export function ChangelogSection({ load = loadChangelog }: { load?: () => Promise<Changelog> }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setState({ status: "loading" });
    load().then(
      (changelog) => live && setState({ status: "ready", changelog }),
      () => live && setState({ status: "error" }),
    );
    return () => {
      live = false;
    };
  }, [load, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return (
    <div className={styles.section}>
      <h3 id="changelog-title" className={styles.heading}>
        Changelog
      </h3>
      {state.status === "loading" && (
        <p role="status" className={styles.note}>
          Loading changelog…
        </p>
      )}
      {state.status === "error" && (
        <div role="alert" className={styles.note}>
          <p className={styles.noteText}>The changelog could not be loaded.</p>
          <button type="button" className={styles.retry} onClick={retry}>
            <RefreshCw size={16} aria-hidden="true" />
            Retry
          </button>
        </div>
      )}
      {state.status === "ready" && (
        // A scrollable region must be keyboard focusable, and needs a name for screen readers.
        <div className={styles.scroll} role="region" aria-labelledby="changelog-title" tabIndex={0} data-scroll-container>
          <ol className={styles.entries}>
            {state.changelog.entries.map((entry) => (
              <li key={`${entry.commit}-${entry.pr ?? 0}`} className={styles.entry}>
                <h4 className={styles.entryTitle}>{entry.title}</h4>
                <p className={styles.meta}>
                  <time dateTime={entry.date}>{entry.date}</time>
                  {entry.pr !== undefined && ` · PR #${entry.pr}`}
                  {` · ${entry.commit}`}
                </p>
                <ul className={styles.changes}>
                  {entry.changes.map((change, i) => (
                    <li key={i} className={styles.change}>
                      <span className={`${styles.badge} ${styles[change.type]}`}>{TYPE_LABEL[change.type]}</span>{" "}
                      {change.text}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
