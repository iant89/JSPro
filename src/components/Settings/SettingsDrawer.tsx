import { LayoutPanelLeft, RotateCcw, X } from "lucide-react";
import { lazy, Suspense, useEffect, useId, useState } from "react";
import { layoutActions, settingsActions, uiActions } from "../../app/appStore";
import { useAppServices } from "../../app/StoreContext";
import { useStoreSelector } from "../../hooks/useStoreSelector";
import { isRunnable } from "../../utils/virtualPath";
import { SETTINGS_LIMITS } from "../../services/settings/SettingsPersistence";
import type { QuickSymbolVisibility } from "../../types/settings";
import { effectiveEditorFontSize } from "../../utils/fontSize";
import { AnalysisModeControl } from "./AnalysisModeControl";
import { Drawer } from "../Drawer/Drawer";
import styles from "./SettingsDrawer.module.css";

/** The vault section is its own chunk: it loads only when Settings opens. */
const VaultSettingsSection = lazy(() => import("../Vault/VaultSettingsSection"));

/** Application settings. Open state is `ui.settingsOpen`; only settings with a live effect are listed. */
export function SettingsDrawer() {
  const open = useStoreSelector((s) => s.ui.settingsOpen);
  return open ? <SettingsDrawerContent /> : null;
}

function SettingsDrawerContent() {
  const { store } = useAppServices();
  const close = () => uiActions.setSettingsOpen(store, false);
  const blockPinchZoom = useStoreSelector((s) => s.settings.blockPinchZoom);
  const mobile = useStoreSelector((s) => s.ui.mobileLayout);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [layoutReset, setLayoutReset] = useState(false);
  const pinchLabelId = useId();
  const pinchHintId = useId();

  return (
    <Drawer side="right" label="Settings" onClose={close}>
      <header className={styles.header}>
        <h2 className={styles.title}>SETTINGS</h2>
        <button type="button" className={styles.iconButton} aria-label="Close settings" onClick={close}>
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className={styles.body} data-scroll-container>
        <section className={styles.group} aria-label="Display">
          <div className={styles.row}>
            <div className={styles.text}>
              <span id={pinchLabelId} className={styles.label}>
                Block Pinch-to-Zoom
              </span>
              <span id={pinchHintId} className={styles.hint}>
                Stops iOS Safari pinch gestures from zooming the page.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={blockPinchZoom}
              aria-labelledby={pinchLabelId}
              aria-describedby={pinchHintId}
              className={styles.switch}
              onClick={() => settingsActions.patch(store, { blockPinchZoom: !blockPinchZoom })}
            >
              <span className={styles.knob} aria-hidden="true" />
            </button>
          </div>
          <FontSizeControl mobile={mobile} />
          <AutosaveControls />
          <QuickSymbolControl />
        </section>

        <section className={styles.group} aria-label="Run">
          <EntryFileControl />
          <StepLimitControl />
        </section>

        <section className={styles.group} aria-label="Diagnostics">
          <AnalysisModeControl />
          <TimelineRecordingControl />
          <UpdateNoticeControl />
        </section>

        <section className={styles.group} aria-label="Security">
          <h3 className={styles.title}>CREDENTIAL VAULT</h3>
          <Suspense fallback={<p className={styles.hint}>Loading…</p>}>
            <VaultSettingsSection />
          </Suspense>
        </section>

        <section className={styles.group} aria-label="Reset">
          <button
            type="button"
            className={styles.action}
            onClick={() => {
              layoutActions.reset(store);
              setLayoutReset(true);
            }}
          >
            <LayoutPanelLeft size={16} aria-hidden="true" />
            Reset layout
          </button>
          {layoutReset && (
            <p className={styles.status} role="status">
              Layout reset to defaults.
            </p>
          )}
          {confirmingReset ? (
            <div className={styles.confirm} role="alertdialog" aria-label="Confirm reset all settings">
              <p className={styles.confirmText}>Reset every setting to its default?</p>
              <div className={styles.confirmButtons}>
                <button
                  type="button"
                  className={styles.danger}
                  onClick={() => {
                    settingsActions.reset(store);
                    setConfirmingReset(false);
                  }}
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  Confirm reset
                </button>
                <button type="button" className={styles.action} autoFocus onClick={() => setConfirmingReset(false)}>
                  <X size={16} aria-hidden="true" />
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className={styles.action} onClick={() => setConfirmingReset(true)}>
              <RotateCcw size={16} aria-hidden="true" />
              Reset all settings
            </button>
          )}
        </section>

        <p className={styles.note}>More settings appear as features land.</p>
      </div>
    </Drawer>
  );
}

function FontSizeControl({ mobile }: { mobile: boolean }) {
  const { store } = useAppServices();
  const size = useStoreSelector((s) => s.settings.editorFontSize);
  const { min, max } = SETTINGS_LIMITS.editorFontSize;
  const inputId = useId();
  const hintId = useId();
  const [draft, setDraft] = useState(String(size));
  const effective = effectiveEditorFontSize(size, mobile);

  // Follow external changes (reset all, another tab of code) while not mid-edit.
  useEffect(() => {
    setDraft(String(size));
  }, [size]);

  const commit = (text: string) => {
    setDraft(text);
    const n = Number(text);
    if (text.trim() !== "" && Number.isInteger(n) && n >= min && n <= max) {
      settingsActions.patch(store, { editorFontSize: n });
    }
  };

  return (
    <div className={styles.field}>
      <label htmlFor={inputId} className={styles.label}>
        Editor font size (px)
      </label>
      <input
        id={inputId}
        className={styles.number}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={draft}
        aria-describedby={hintId}
        onChange={(event) => commit(event.target.value)}
        onBlur={() => setDraft(String(size))}
      />
      <span id={hintId} className={styles.hint}>
        Allowed {min}-{max}. {mobile ? `Applied size on this screen: ${effective.size}px.` : `Applied size: ${effective.size}px.`}
      </span>
      {effective.clamped && (
        <p className={styles.warning} role="alert">
          Raised to {effective.size}px on mobile to prevent the browser from zooming when you tap the editor.
        </p>
      )}
    </div>
  );
}

const AUTOSAVE_DEBOUNCE_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 500, label: "500 ms" },
  { value: 800, label: "800 ms (default)" },
  { value: 1000, label: "1 s" },
  { value: 2000, label: "2 s" },
  { value: 5000, label: "5 s" },
];

function AutosaveControls() {
  const { store } = useAppServices();
  const enabled = useStoreSelector((s) => s.settings.autosaveEnabled);
  const debounceMs = useStoreSelector((s) => s.settings.autosaveDebounceMs);
  const toggleLabelId = useId();
  const toggleHintId = useId();
  const selectId = useId();
  const selectHintId = useId();
  // A value restored from storage may not be one of the offered steps; keep it visible rather than mislabel it.
  const options = AUTOSAVE_DEBOUNCE_OPTIONS.some((o) => o.value === debounceMs)
    ? AUTOSAVE_DEBOUNCE_OPTIONS
    : [...AUTOSAVE_DEBOUNCE_OPTIONS, { value: debounceMs, label: `${debounceMs} ms` }].sort((a, b) => a.value - b.value);

  return (
    <>
      <div className={styles.row}>
        <div className={styles.text}>
          <span id={toggleLabelId} className={styles.label}>
            Autosave
          </span>
          <span id={toggleHintId} className={styles.hint}>
            Saves edits to browser storage while you type.
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-labelledby={toggleLabelId}
          aria-describedby={toggleHintId}
          className={styles.switch}
          onClick={() => settingsActions.patch(store, { autosaveEnabled: !enabled })}
        >
          <span className={styles.knob} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.field}>
        <label htmlFor={selectId} className={styles.label}>
          Autosave delay
        </label>
        <select
          id={selectId}
          className={styles.select}
          value={debounceMs}
          disabled={!enabled}
          aria-describedby={selectHintId}
          onChange={(event) => settingsActions.patch(store, { autosaveDebounceMs: Number(event.target.value) })}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <span id={selectHintId} className={styles.hint}>
          {enabled ? "Wait this long after your last edit before saving." : "Turn on autosave to change the delay."}
        </span>
      </div>
    </>
  );
}

const QUICK_SYMBOL_OPTIONS: ReadonlyArray<{ value: QuickSymbolVisibility; label: string }> = [
  { value: "auto", label: "Auto on touch" },
  { value: "always", label: "Always On" },
  { value: "never", label: "Always Off" },
];

function TimelineRecordingControl() {
  const { store } = useAppServices();
  const on = useStoreSelector((s) => s.settings.timelineAutoRecord);
  const labelId = useId();
  const hintId = useId();
  return (
    <div className={styles.row}>
      <div className={styles.text}>
        <span id={labelId} className={styles.label}>
          Automatic timeline recording
        </span>
        <span id={hintId} className={styles.hint}>
          Records when problems appear, change, move or are fixed. Keeps the latest 2,000 events per project.
        </span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={labelId}
        aria-describedby={hintId}
        className={styles.switch}
        onClick={() => settingsActions.patch(store, { timelineAutoRecord: !on })}
      >
        <span className={styles.knob} aria-hidden="true" />
      </button>
    </div>
  );
}

function UpdateNoticeControl() {
  const { store } = useAppServices();
  const on = useStoreSelector((s) => s.settings.notifyOnUpdate);
  const labelId = useId();
  const hintId = useId();
  return (
    <div className={styles.row}>
      <div className={styles.text}>
        <span id={labelId} className={styles.label}>
          Notify about new versions
        </span>
        <span id={hintId} className={styles.hint}>
          Checks about once a minute and asks you to refresh when a new version is deployed.
        </span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={labelId}
        aria-describedby={hintId}
        className={styles.switch}
        onClick={() => settingsActions.patch(store, { notifyOnUpdate: !on })}
      >
        <span className={styles.knob} aria-hidden="true" />
      </button>
    </div>
  );
}

function QuickSymbolControl() {
  const { store } = useAppServices();
  const value = useStoreSelector((s) => s.settings.quickSymbolToolbar);
  const labelId = useId();
  return (
    <div className={styles.field} role="radiogroup" aria-labelledby={labelId}>
      <span id={labelId} className={styles.label}>
        Quick-Symbol Toolbar
      </span>
      <div className={styles.confirmButtons}>
        {QUICK_SYMBOL_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            className={styles.choice}
            onClick={() => settingsActions.patch(store, { quickSymbolToolbar: option.value })}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const STEP_LIMIT_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1_000, label: "1,000 steps" },
  { value: 10_000, label: "10,000 steps (default)" },
  { value: 100_000, label: "100,000 steps" },
  { value: 1_000_000, label: "1,000,000 steps" },
];

function StepLimitControl() {
  const { store } = useAppServices();
  const limit = useStoreSelector((s) => s.settings.debuggerStepLimit);
  const selectId = useId();
  const hintId = useId();
  const options = STEP_LIMIT_OPTIONS.some((o) => o.value === limit)
    ? STEP_LIMIT_OPTIONS
    : [...STEP_LIMIT_OPTIONS, { value: limit, label: `${limit.toLocaleString("en-US")} steps` }].sort((a, b) => a.value - b.value);
  return (
    <div className={styles.field}>
      <label htmlFor={selectId} className={styles.label}>
        Debugger trace step limit
      </label>
      <select
        id={selectId}
        className={styles.select}
        value={limit}
        aria-describedby={hintId}
        onChange={(event) => settingsActions.patch(store, { debuggerStepLimit: Number(event.target.value) })}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <span id={hintId} className={styles.hint}>
        A recorded run stops after this many steps, which also ends infinite loops. Very large traces are cut at a size limit.
      </span>
    </div>
  );
}

function EntryFileControl() {
  const { store, workspace } = useAppServices();
  const entryFile = useStoreSelector((s) => s.settings.entryFile);
  // Re-read paths when the project's files change.
  const nodes = useStoreSelector((s) => s.projects.nodes);
  const selectId = useId();
  const hintId = useId();
  const paths = nodes
    .filter((n) => n.kind === "file")
    .map((n) => workspace.files.pathOf(n.id) ?? n.name)
    .filter(isRunnable)
    .sort();
  // A saved entry that no longer exists stays visible (and is reported by Run) rather than silently changing.
  const options = entryFile === "" || paths.includes(entryFile) ? paths : [entryFile, ...paths];
  return (
    <div className={styles.field}>
      <label htmlFor={selectId} className={styles.label}>
        Entry file
      </label>
      <select
        id={selectId}
        className={styles.select}
        value={entryFile}
        aria-describedby={hintId}
        onChange={(event) => settingsActions.patch(store, { entryFile: event.target.value })}
      >
        <option value="">Automatic (active file, else main.ts)</option>
        {options.map((path) => (
          <option key={path} value={path}>
            {paths.includes(path) ? path : `${path} (missing)`}
          </option>
        ))}
      </select>
      <span id={hintId} className={styles.hint}>
        The file Run starts from. Automatic runs the file in the active tab, or main.ts when that tab is not runnable.
      </span>
    </div>
  );
}
