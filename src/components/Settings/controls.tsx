import { useEffect, useId, useState, type ReactNode } from "react";
import { useRovingFocus } from "../../hooks/useRovingFocus";
import styles from "./controls.module.css";

/**
 * Shared Settings controls. Every section builds from these so labels, hints, 16px text and 44px targets
 * stay consistent. They are presentational: the caller owns the setting and passes the current value in.
 */

/** A titled block of related controls. */
export function SettingsGroup({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return (
    <section className={styles.group} aria-label={label}>
      {title !== undefined && <h3 className={styles.title}>{title}</h3>}
      {children}
    </section>
  );
}

/** A labelled on/off switch with a hint. */
export function SwitchRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const labelId = useId();
  const hintId = useId();
  return (
    <div className={styles.row}>
      <div className={styles.text}>
        <span id={labelId} className={styles.label}>
          {label}
        </span>
        <span id={hintId} className={styles.hint}>
          {hint}
        </span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={hintId}
        className={styles.switch}
        onClick={() => onChange(!checked)}
      >
        <span className={styles.knob} aria-hidden="true" />
      </button>
    </div>
  );
}

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
}

/**
 * Returns `options` plus the current value when it is not among them, so a value restored from storage stays
 * visible instead of being mislabelled as another option. `labelFor` names the extra entry.
 */
export function withCurrentOption<T extends string | number>(
  options: ReadonlyArray<SelectOption<T>>,
  current: T,
  labelFor: (value: T) => string,
): ReadonlyArray<SelectOption<T>> {
  if (options.some((o) => o.value === current)) return options;
  return [...options, { value: current, label: labelFor(current) }].sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
}

/** A labelled native select with a hint. Numeric option values are converted back to numbers. */
export function SelectField<T extends string | number>({
  label,
  hint,
  value,
  options,
  disabled,
  onChange,
  children,
}: {
  label: string;
  hint: string;
  value: T;
  options: ReadonlyArray<SelectOption<T>>;
  disabled?: boolean;
  onChange: (next: T) => void;
  /** Extra <option>s placed before `options` (e.g. an "Automatic" entry). */
  children?: ReactNode;
}) {
  const selectId = useId();
  const hintId = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={selectId} className={styles.label}>
        {label}
      </label>
      <select
        id={selectId}
        className={styles.select}
        value={value}
        disabled={disabled}
        aria-describedby={hintId}
        onChange={(event) => {
          const raw = event.target.value;
          onChange((typeof value === "number" ? Number(raw) : raw) as T);
        }}
      >
        {children}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <span id={hintId} className={styles.hint}>
        {hint}
      </span>
    </div>
  );
}

/**
 * A labelled integer input. Typing is held as a draft and committed only while it is a valid integer in range;
 * blur restores the stored value. `children` render after the hint (e.g. a warning).
 */
export function NumberField({
  label,
  hint,
  value,
  min,
  max,
  onCommit,
  children,
}: {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  onCommit: (next: number) => void;
  children?: ReactNode;
}) {
  const inputId = useId();
  const hintId = useId();
  const [draft, setDraft] = useState(String(value));

  // Follow external changes (reset all, another control) while not mid-edit.
  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = (text: string) => {
    setDraft(text);
    const n = Number(text);
    if (text.trim() !== "" && Number.isInteger(n) && n >= min && n <= max) onCommit(n);
  };

  return (
    <div className={styles.field}>
      <label htmlFor={inputId} className={styles.label}>
        {label}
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
        onBlur={() => setDraft(String(value))}
      />
      <span id={hintId} className={styles.hint}>
        {hint}
      </span>
      {children}
    </div>
  );
}

/** A radiogroup of buttons (2-4 short options). The hint sits inside the group and describes it. */
export function ChoiceGroup<T extends string>({
  label,
  hint,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  value: T;
  options: ReadonlyArray<SelectOption<T>>;
  disabled?: boolean;
  onChange: (next: T) => void;
}) {
  const labelId = useId();
  const hintId = useId();
  const roving = useRovingFocus(
    options.length,
    options.findIndex((o) => o.value === value),
    (i) => {
      const next = options[i];
      if (next !== undefined) onChange(next.value);
    },
  );
  return (
    <div className={styles.field} role="radiogroup" aria-labelledby={labelId} aria-describedby={hint !== undefined ? hintId : undefined}>
      <span id={labelId} className={styles.label}>
        {label}
      </span>
      <div className={styles.confirmButtons}>
        {options.map((option, index) => (
          <button
            key={option.value}
            ref={roving.register(index)}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            tabIndex={roving.tabIndex(index)}
            disabled={disabled}
            className={styles.choice}
            onClick={() => onChange(option.value)}
            onKeyDown={(e) => roving.onKeyDown(e, index)}
          >
            {option.label}
          </button>
        ))}
      </div>
      {hint !== undefined && (
        <span id={hintId} className={styles.hint}>
          {hint}
        </span>
      )}
    </div>
  );
}

/** A full-width action button; `danger` marks a destructive one. */
export function ActionButton({
  children,
  danger = false,
  autoFocus,
  onClick,
}: {
  children: ReactNode;
  danger?: boolean;
  autoFocus?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={danger ? styles.danger : styles.action} autoFocus={autoFocus} onClick={onClick}>
      {children}
    </button>
  );
}

/** Hint-sized text for inline status and loading lines. */
export function SettingsNote({ role, children }: { role?: "status" | "alert"; children: ReactNode }) {
  const className = role === "alert" ? styles.warning : role === "status" ? styles.status : styles.hint;
  return (
    <p className={className} role={role} style={role === undefined ? { margin: 0 } : undefined}>
      {children}
    </p>
  );
}

/** Confirmation box for a destructive action. */
export function ConfirmBox({ label, text, children }: { label: string; text: string; children: ReactNode }) {
  return (
    <div className={styles.confirm} role="alertdialog" aria-label={label}>
      <p className={styles.confirmText}>{text}</p>
      <div className={styles.confirmButtons}>{children}</div>
    </div>
  );
}
