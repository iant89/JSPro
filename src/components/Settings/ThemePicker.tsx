import { useId } from "react";
import { useRovingFocus } from "../../hooks/useRovingFocus";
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
  const selectedIndex = Math.max(0, OPTIONS.findIndex((o) => o.value === value));
  const roving = useRovingFocus(OPTIONS.length, selectedIndex, (i) => onChange(OPTIONS[i]!.value));

  return (
    <div className={styles.field}>
      <span id={labelId} className={styles.label}>
        Theme
      </span>
      <div className={styles.cards} role="radiogroup" aria-labelledby={labelId}>
        {OPTIONS.map((option, index) => (
          <button
            key={option.value}
            ref={roving.register(index)}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            tabIndex={roving.tabIndex(index)}
            className={styles.card}
            data-testid={`theme-${option.value}`}
            onClick={() => onChange(option.value)}
            onKeyDown={(e) => roving.onKeyDown(e, index)}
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
