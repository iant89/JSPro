import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

/** Dark graphite editor chrome. Colors come from the app tokens in styles/tokens.css. */
const chrome = EditorView.theme(
  {
    "&": {
      height: "100%",
      color: "var(--color-text)",
      backgroundColor: "var(--color-bg)",
      fontSize: "var(--editor-font-size, 16px)",
    },
    "&.cm-focused": { outline: "none" },
    ".cm-scroller": {
      overflow: "auto",
      lineHeight: "1.5",
      touchAction: "pan-x pan-y",
      overscrollBehavior: "contain",
    },
    ".cm-content": { caretColor: "var(--color-accent)", padding: "var(--space-2) 0" },
    /* Our caret, drawn by drawSelection(). Two pixels wide so it stays visible on dense
       mobile screens; the base theme's 1.2px black line is overridden here. */
    ".cm-cursor, .cm-dropCursor": {
      borderLeftColor: "var(--color-accent)",
      borderLeftWidth: "2px",
      borderLeftStyle: "solid",
      marginLeft: "-1px",
    },
    ".cm-gutters": {
      backgroundColor: "var(--color-surface)",
      color: "var(--color-text-muted)",
      border: "none",
      borderRight: "1px solid var(--color-border)",
    },
    ".cm-activeLine": { backgroundColor: "rgba(122, 162, 247, 0.08)" },
    ".cm-activeLineGutter": { backgroundColor: "rgba(122, 162, 247, 0.12)", color: "var(--color-text)" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
      { backgroundColor: "rgba(122, 162, 247, 0.3)" },
    ".cm-matchingBracket": { backgroundColor: "rgba(122, 162, 247, 0.3)", outline: "1px solid var(--color-accent)" },
    ".cm-nonmatchingBracket": { backgroundColor: "rgba(247, 118, 142, 0.3)" },
    ".cm-selectionMatch": { backgroundColor: "rgba(224, 175, 104, 0.25)" },
    ".cm-searchMatch": { backgroundColor: "rgba(224, 175, 104, 0.3)", outline: "1px solid var(--color-warning)" },
    ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "rgba(122, 162, 247, 0.4)" },
    /* Problem markers. Underlines are not colour-only: the tooltip names the severity in text. */
    ".cm-problem": { textDecorationLine: "underline", textDecorationStyle: "wavy", textUnderlineOffset: "3px" },
    ".cm-problem-error": { textDecorationColor: "var(--color-error)" },
    ".cm-problem-warning": { textDecorationColor: "var(--color-warning)" },
    ".cm-problem-information": { textDecorationColor: "var(--color-info)" },
    ".cm-problem-focus": { backgroundColor: "rgba(247, 118, 142, 0.25)", outline: "1px solid var(--color-error)" },
    ".cm-statement-active": { backgroundColor: "rgba(122, 162, 247, 0.22)", outline: "1px solid var(--color-info)" },
    ".cm-tooltip:has(.cm-problem-tooltip)": {
      backgroundColor: "var(--color-surface-raised)",
      color: "var(--color-text)",
      border: "1px solid var(--color-border-strong)",
      borderRadius: "var(--radius)",
      maxWidth: "min(92vw, 520px)",
    },
    ".cm-problem-tooltip": { padding: "var(--space-2)", fontSize: "14px", fontFamily: "var(--font-ui)" },
    ".cm-problem-tooltip-row": { padding: "var(--space-1) 0", overflowWrap: "anywhere" },
    ".cm-problem-tooltip-error strong": { color: "var(--color-error)" },
    ".cm-problem-tooltip-warning strong": { color: "var(--color-warning)" },
    ".cm-problem-tooltip-information strong": { color: "var(--color-info)" },
    ".cm-problem-tooltip-close": {
      minWidth: "var(--touch-target)",
      minHeight: "var(--touch-target)",
      marginTop: "var(--space-1)",
      background: "transparent",
      color: "var(--color-text)",
      border: "1px solid var(--color-border-strong)",
      borderRadius: "var(--radius)",
      fontSize: "14px",
    },
    /* Breakpoints: a dot column left of the numbers, and the number itself turns red and bold. */
    ".cm-breakpoint-gutter .cm-gutterElement": {
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      minWidth: "16px",
      color: "var(--color-error)",
      cursor: "pointer",
    },
    ".cm-lineNumbers .cm-gutterElement": { cursor: "pointer" },
    ".cm-lineNumbers .cm-gutterElement.cm-breakpoint-line": { color: "var(--color-error)", fontWeight: "700" },
    /* Touch: after a tap the gutter widens so a line number is a finger-sized target (rows stay one line tall). */
    ".cm-scroller.cm-bp-expanded .cm-breakpoint-gutter .cm-gutterElement": { minWidth: "24px" },
    ".cm-scroller.cm-bp-expanded .cm-lineNumbers .cm-gutterElement": {
      minWidth: "44px",
      textAlign: "center",
      boxSizing: "border-box",
    },
    ".cm-scroller.cm-bp-expanded .cm-gutters": { backgroundColor: "var(--color-surface-raised)" },
    ".cm-foldGutter span": { display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: "24px" },
    ".cm-foldPlaceholder": {
      backgroundColor: "var(--color-surface-raised)",
      border: "1px solid var(--color-border)",
      color: "var(--color-text-muted)",
    },
    /* Search panel: tap-friendly controls, 16px text so iOS never zooms on focus. */
    ".cm-panels": {
      backgroundColor: "var(--color-surface)",
      color: "var(--color-text)",
      borderColor: "var(--color-border)",
    },
    ".cm-panel.cm-search": { padding: "var(--space-2)", display: "flex", flexWrap: "wrap", gap: "var(--space-1)" },
    ".cm-panel.cm-search input, .cm-panel.cm-search button, .cm-panel.cm-search label": {
      fontSize: "16px",
      minHeight: "var(--touch-target)",
      margin: "0",
    },
    ".cm-panel.cm-search input[type=text]": {
      minWidth: "0",
      flex: "1 1 8em",
      padding: "0 var(--space-2)",
      backgroundColor: "var(--color-bg)",
      border: "1px solid var(--color-border-strong)",
      borderRadius: "var(--radius)",
    },
    ".cm-panel.cm-search button": {
      minWidth: "var(--touch-target)",
      padding: "0 var(--space-3)",
      backgroundColor: "var(--color-surface-raised)",
      border: "1px solid var(--color-border-strong)",
      borderRadius: "var(--radius)",
      backgroundImage: "none",
    },
    ".cm-panel.cm-search label": { display: "inline-flex", alignItems: "center", gap: "var(--space-1)" },
    ".cm-panel.cm-search input[type=checkbox]": { width: "20px", height: "20px" },
    ".cm-panel.cm-search [name=close]": { position: "static", marginLeft: "auto" },
    ".cm-tooltip": {
      backgroundColor: "var(--color-surface-raised)",
      border: "1px solid var(--color-border)",
      color: "var(--color-text)",
    },
    /* Completion popup: 16px text and 44px rows so it is usable by touch and never triggers iOS zoom. */
    ".cm-tooltip.cm-tooltip-autocomplete > ul": {
      fontFamily: "var(--font-ui)",
      fontSize: "16px",
      maxHeight: "min(40vh, 14em)",
      touchAction: "pan-y",
    },
    ".cm-tooltip.cm-tooltip-autocomplete > ul > li": {
      display: "flex",
      alignItems: "center",
      minHeight: "var(--touch-target)",
      padding: "0 var(--space-2)",
    },
    ".cm-tooltip-autocomplete ul li[aria-selected]": {
      backgroundColor: "var(--color-accent)",
      color: "var(--color-accent-contrast)",
    },
    ".cm-completionDetail": { marginLeft: "var(--space-2)", opacity: "0.7" },
    ".cm-tooltip.cm-completionInfo": {
      fontSize: "14px",
      padding: "var(--space-2)",
      maxWidth: "min(24em, 80vw)",
      overflow: "auto",
      overflowWrap: "anywhere",
    },
    ".cm-completion-signature": { display: "block", whiteSpace: "pre-wrap", fontFamily: "var(--font-mono, monospace)" },
    ".cm-completion-doc": { marginTop: "var(--space-1)", color: "var(--color-text-muted)" },
  },
  { dark: true },
);

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier, t.controlKeyword], color: "#bb9af7" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "#9ece6a" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "#ff9e64" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "#6b7280", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName], color: "#7aa2f7" },
  { tag: [t.definition(t.variableName), t.definition(t.propertyName)], color: "#e3e6ea" },
  { tag: [t.typeName, t.className, t.namespace], color: "#2ac3de" },
  { tag: [t.propertyName, t.attributeName], color: "#73daca" },
  { tag: [t.tagName], color: "#f7768e" },
  { tag: [t.operator, t.punctuation, t.bracket], color: "#89ddff" },
  { tag: [t.meta, t.processingInstruction], color: "#9aa1ab" },
  { tag: t.invalid, color: "#f7768e" },
]);

export const editorTheme: Extension = [chrome, syntaxHighlighting(highlight)];
