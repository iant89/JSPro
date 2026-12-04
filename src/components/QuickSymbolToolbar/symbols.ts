export interface QuickSymbol {
  /** Text inserted at the cursor. `null` means the Tab key action. */
  insert: string | null;
  label: string;
  /** Accessible name (symbols alone read poorly with screen readers). */
  name: string;
}

const s = (insert: string, name: string): QuickSymbol => ({ insert, label: insert, name });

export const QUICK_SYMBOLS: readonly QuickSymbol[] = [
  { insert: null, label: "Tab", name: "Tab" },
  s("{", "Left brace"),
  s("}", "Right brace"),
  s("(", "Left parenthesis"),
  s(")", "Right parenthesis"),
  s("[", "Left bracket"),
  s("]", "Right bracket"),
  s(";", "Semicolon"),
  s(":", "Colon"),
  s("=>", "Arrow"),
  s('"', "Double quote"),
  s("'", "Single quote"),
  s("`", "Backtick"),
  s(".", "Period"),
  s(",", "Comma"),
  s("=", "Equals"),
  s("!", "Exclamation mark"),
  s("?", "Question mark"),
  s("&", "Ampersand"),
  s("|", "Pipe"),
  s("<", "Less than"),
  s(">", "Greater than"),
  s("/", "Slash"),
  s("\\", "Backslash"),
];
