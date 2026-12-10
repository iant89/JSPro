import { useId, useRef, type KeyboardEvent } from "react";
import { THEMES } from "../../services/theme/themes";
import type { ThemeId, ThemePreference } from "../../types/settings";
import styles from "./ThemePicker.module.css";

interface Option {
  value: ThemePreference;
  label: string;
  hint: string;
  /** Theme ids whose tokens paint the swatch. "Match system" shows a light and a dark half. */
  swatch: readonly ThemeId[];
}

const HINTS: Record<ThemeId, string> = {
  "dark-graphite": "The default dark theme.",
  light: "White editor, soft grey chrome.",
  "high-contrast": "Black and white with 7:1 text and a yellow focus ring.",
};

const OPTIONS: readonly Option[] = [
  ...THEMES.map((t) => ({ value: t.id, label: t.label, hint: HINTS[t.id], swatch: [t.id] as readonly ThemeId[] })),
  { value: "system", label: "Match system", hint: "Follows your device's light, dark and high-contrast settings.", swatch: ["light", "dark-graphite"] },
];

/**
 * Theme radio cards. A swatch is a few elements carrying `data-theme`, so it paints with that theme's
 * own tokens whatever theme is active. Arrow keys move the selection (roving tabindex), and the choice
 * applies at once: ThemeService reacts to the setting, no reload.
 */
export function ThemePicker({ value, onChange }: { value: ThemePreference; onChange: (next: ThemePreference) => void }) {
  const labelId = useId();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(0, OPTIONS.findIndex((o) => o.value === value));

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = index;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % OPTIONS.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + OPTIONS.length) % OPTIONS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = OPTIONS.length - 1;
    else return;
    event.preventDefault();
    onChange(OPTIONS[next]!.value);
    refs.current[next]?.focus();
  };

  return (
    <div className={styles.field}>
      <span id={labelId} className={styles.label}>
        Theme
      </span>
      <div className={styles.cards} role="radiogroup" aria-labelledby={labelId}>
        {OPTIONS.map((option, index) => (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            tabIndex={index === selectedIndex ? 0 : -1}
            className={styles.card}
            data-testid={`theme-${option.value}`}
            onClick={() => onChange(option.value)}
            onKeyDown={(e) => onKeyDown(e, index)}
          >
            <span className={styles.swatches} aria-hidden="true">
              {option.swatch.map((id) => (
                <span key={id} className={styles.swatch} data-theme={id}>
                  <span className={styles.barText} />
                  <span className={styles.barAccent} />
                  <span className={styles.barRaised} />
                </span>
              ))}
            </span>
            <span className={styles.name}>{option.label}</span>
            <span className={styles.hint}>{option.hint}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
