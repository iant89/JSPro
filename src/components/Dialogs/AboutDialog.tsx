import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { APP_DESCRIPTION, APP_NAME, APP_VERSION } from "../../app/appInfo";
import { uiActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import styles from "./AboutDialog.module.css";
import { ChangelogSection } from "./ChangelogSection";

export function AboutDialog() {
  const open = useStoreSelector((s) => s.ui.aboutOpen);
  return open ? <AboutDialogContent /> : null;
}

function AboutDialogContent() {
  const { store } = useAppServices();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        uiActions.setAboutOpen(store, false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener !== null && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [store]);

  return (
    <div className={styles.overlay}>
      <div className={styles.scrim} aria-hidden="true" onClick={() => uiActions.setAboutOpen(store, false)} />
      <div role="dialog" aria-modal="true" aria-labelledby="about-title" className={styles.dialog}>
        <header className={styles.header}>
          <h2 id="about-title" className={styles.title}>
            About {APP_NAME}
          </h2>
          <button
            ref={closeRef}
            type="button"
            className={styles.close}
            aria-label="Close"
            onClick={() => uiActions.setAboutOpen(store, false)}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className={styles.body}>
          <p className={styles.description}>{APP_DESCRIPTION}</p>
          <p className={styles.version}>Version {APP_VERSION}</p>
          <ChangelogSection />
        </div>
      </div>
    </div>
  );
}
