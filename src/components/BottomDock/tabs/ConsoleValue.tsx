import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import type { SerializedValue } from "../../../types/execution";
import styles from "../BottomDock.module.css";
import { inlinePreview, isExpandable } from "./consoleModel";

const PRIMITIVE_CLASS: Partial<Record<SerializedValue["type"], string>> = {
  number: "vNumber",
  bigint: "vNumber",
  boolean: "vKeyword",
  null: "vKeyword",
  undefined: "vKeyword",
  string: "vString",
  symbol: "vString",
  function: "vFunction",
  circular: "vMuted",
  unserializable: "vMuted",
};

function MoreRow({ children }: { children: string }) {
  return <li className={styles.valueMore}>{children}</li>;
}

function Children({ value }: { value: SerializedValue }) {
  switch (value.type) {
    case "array":
      return (
        <ul className={styles.valueChildren}>
          {value.items.map((item, i) => (
            <li key={i}>
              <ValueNode label={String(i)} value={item} nested />
            </li>
          ))}
          {value.length > value.items.length && <MoreRow>{`… ${value.length - value.items.length} more not shown`}</MoreRow>}
        </ul>
      );
    case "object":
      return (
        <ul className={styles.valueChildren}>
          {value.entries.map((e) => (
            <li key={e.key}>
              <ValueNode label={e.key} value={e.value} nested />
            </li>
          ))}
          {value.truncated === true && <MoreRow>… more properties not shown</MoreRow>}
        </ul>
      );
    case "map":
      return (
        <ul className={styles.valueChildren}>
          {value.entries.map(([k, v], i) => (
            <li key={i}>
              <ValueNode label={inlinePreview(k, 1)} value={v} nested />
            </li>
          ))}
          {value.truncated === true && <MoreRow>{`… ${value.size - value.entries.length} more not shown`}</MoreRow>}
        </ul>
      );
    case "set":
      return (
        <ul className={styles.valueChildren}>
          {value.values.map((v, i) => (
            <li key={i}>
              <ValueNode label={String(i)} value={v} nested />
            </li>
          ))}
          {value.truncated === true && <MoreRow>{`… ${value.size - value.values.length} more not shown`}</MoreRow>}
        </ul>
      );
    case "error":
      return <pre className={styles.valueStack}>{value.stack}</pre>;
    default:
      return null;
  }
}

export interface ValueNodeProps {
  value: SerializedValue;
  /** Property name or index shown before the value. */
  label?: string;
  /** Strings are quoted when nested; a top-level string prints raw. */
  nested?: boolean;
}

/** One serialized value: an inline preview, or a tap target that expands to its members. */
export function ValueNode({ value, label, nested = false }: ValueNodeProps) {
  const [open, setOpen] = useState(false);
  const text = value.type === "string" && !nested ? value.value : inlinePreview(value);
  const tone = styles[PRIMITIVE_CLASS[value.type] ?? "vObject"];
  const suffix = value.type === "string" && value.truncated === true ? " … (truncated)" : "";
  const head = (
    <>
      {label !== undefined && <span className={styles.valueKey}>{label}: </span>}
      <span className={tone}>{text}</span>
      {suffix}
    </>
  );
  if (!isExpandable(value)) {
    return <span className={styles.valueLeaf}>{head}</span>;
  }
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <span className={styles.valueNode}>
      <button
        type="button"
        className={styles.valueToggle}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon size={16} aria-hidden="true" />
        <span className={styles.valueHead}>{head}</span>
      </button>
      {open && <Children value={value} />}
    </span>
  );
}
