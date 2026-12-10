import { ArrowLeft, ChevronRight, X } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";
import { uiActions, type SettingsSectionId } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useDialogFocus } from "../../hooks/useDialogFocus";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { findSettingsSection, SETTINGS_SECTIONS } from "./sections/registry";
import styles from "./SettingsDialog.module.css";

/**
 * Application settings (P6E-02). Open state is `ui.settingsOpen`, the visible section is `ui.settingsSection`.
 * Wide screens: a modal with a vertical tablist. Phones: a list of sections, then the chosen section with Back.
 */
export function SettingsDialog() {
  const open = useStoreSelector((s) => s.ui.settingsOpen);
  return open ? <SettingsDialogContent /> : null;
}

function SettingsDialogContent() {
  const { store } = useAppServices();
  const mobile = useStoreSelector((s) => s.ui.mobileLayout);
  const section = useStoreSelector((s) => s.ui.settingsSection);
  const close = () => uiActions.setSettingsOpen(store, false);
  const panelRef = useDialogFocus(close);

  return (
    <div className={styles.root}>
      <div className={styles.scrim} data-testid="settings-scrim" aria-hidden="true" onClick={close} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        tabIndex={-1}
        className={`${styles.panel} ${mobile ? styles.phone : styles.wide}`}
      >
        {mobile ? <PhoneSettings section={section} onClose={close} /> : <WideSettings section={section ?? SETTINGS_SECTIONS[0]!.id} onClose={close} />}
      </div>
    </div>
  );
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" className={styles.iconButton} aria-label="Close settings" onClick={onClose}>
      <X size={20} aria-hidden="true" />
    </button>
  );
}

function WideSettings({ section, onClose }: { section: SettingsSectionId; onClose: () => void }) {
  const { store } = useAppServices();
  const tabRefs = useRef(new Map<SettingsSectionId, HTMLButtonElement>());
  const active = findSettingsSection(section);

  const select = (id: SettingsSectionId) => {
    uiActions.setSettingsSection(store, id);
    tabRefs.current.get(id)?.focus();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const index = SETTINGS_SECTIONS.findIndex((s) => s.id === active.id);
    const count = SETTINGS_SECTIONS.length;
    let next: number;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = (index + 1) % count;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = (index - 1 + count) % count;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = count - 1;
    else return;
    event.preventDefault();
    select(SETTINGS_SECTIONS[next]!.id);
  };

  return (
    <>
      <header className={styles.header}>
        <h2 className={styles.title}>SETTINGS</h2>
        <CloseButton onClose={onClose} />
      </header>
      <div className={styles.wideBody}>
        <div role="tablist" aria-orientation="vertical" aria-label="Settings sections" className={styles.tabs} onKeyDown={onKeyDown}>
          {SETTINGS_SECTIONS.map(({ id, label, Icon }) => (
            <button
              key={id}
              ref={(el) => {
                if (el === null) tabRefs.current.delete(id);
                else tabRefs.current.set(id, el);
              }}
              type="button"
              role="tab"
              id={`settings-tab-${id}`}
              aria-selected={id === active.id}
              aria-controls="settings-tabpanel"
              tabIndex={id === active.id ? 0 : -1}
              className={styles.tab}
              onClick={() => select(id)}
            >
              <Icon size={18} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id="settings-tabpanel"
          aria-labelledby={`settings-tab-${active.id}`}
          className={styles.content}
          data-scroll-container
        >
          <h3 className={styles.sectionTitle}>{active.label}</h3>
          <active.Component />
        </div>
      </div>
    </>
  );
}

function PhoneSettings({ section, onClose }: { section: SettingsSectionId | null; onClose: () => void }) {
  const { store } = useAppServices();
  if (section === null) {
    return (
      <>
        <header className={styles.header}>
          <h2 className={styles.title}>SETTINGS</h2>
          <CloseButton onClose={onClose} />
        </header>
        <nav className={styles.content} aria-label="Settings sections" data-scroll-container>
          <ul className={styles.list}>
            {SETTINGS_SECTIONS.map(({ id, label, Icon }) => (
              <li key={id}>
                <button type="button" className={styles.listItem} onClick={() => uiActions.setSettingsSection(store, id)}>
                  <Icon size={20} aria-hidden="true" />
                  <span className={styles.listLabel}>{label}</span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </>
    );
  }
  const active = findSettingsSection(section);
  return (
    <>
      <header className={styles.header}>
        <button type="button" className={styles.backButton} onClick={() => uiActions.setSettingsSection(store, null)}>
          <ArrowLeft size={20} aria-hidden="true" />
          Back
        </button>
        <h2 className={styles.title}>{active.label.toUpperCase()}</h2>
        <CloseButton onClose={onClose} />
      </header>
      <div className={styles.content} data-scroll-container>
        <active.Component />
      </div>
    </>
  );
}
