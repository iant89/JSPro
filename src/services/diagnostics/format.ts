import ts from "typescript";
import type { VirtualFile } from "../../types/protocol";
import { detectLineSeparator } from "../../components/Editor/lineSeparator";
import { isFormattable } from "./formattable";

/**
 * Document formatting for the Compiler worker, using the TypeScript language service formatter.
 * Only whitespace edits are applied; a file with syntax errors is refused rather than guessed at.
 */

export class FormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FormatError";
  }
}

/** Same rule the editor uses, so inserted breaks match the file (CR-only files stay CR-only). */
function newlineOf(text: string): string {
  return detectLineSeparator(text);
}

function scriptKindOf(path: string): ts.ScriptKind {
  const lower = path.toLowerCase();
  if (lower.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (lower.endsWith(".ts")) return ts.ScriptKind.TS;
  if (lower.endsWith(".jsx")) return ts.ScriptKind.JSX;
  return ts.ScriptKind.JS;
}

export function formatSource(file: VirtualFile, tabSize: number): string {
  if (!isFormattable(file.path)) throw new FormatError("Format Document supports JavaScript and TypeScript files only.");
  const fileName = `/${file.path}`;
  const text = file.content;
  const size = Math.max(1, Math.min(16, Math.floor(tabSize) || 2));
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, allowJs: true, jsx: ts.JsxEmit.Preserve };

  const host: ts.LanguageServiceHost = {
    getCompilationSettings: () => options,
    getScriptFileNames: () => [fileName],
    getScriptVersion: () => "1",
    getScriptKind: () => scriptKindOf(file.path),
    getScriptSnapshot: (name) => (name === fileName ? ts.ScriptSnapshot.fromString(text) : undefined),
    getCurrentDirectory: () => "/",
    getDefaultLibFileName: () => "/lib.d.ts",
    fileExists: (name) => name === fileName,
    readFile: (name) => (name === fileName ? text : undefined),
  };
  const service = ts.createLanguageService(host, ts.createDocumentRegistry());
  try {
    const syntax = service.getSyntacticDiagnostics(fileName);
    if (syntax.length > 0) {
      const first = syntax[0]!;
      const line = first.start === undefined ? 1 : text.slice(0, first.start).split(/\r\n|\r|\n/).length;
      throw new FormatError(`Cannot format: syntax error on line ${line}. Fix it and try again.`);
    }
    const edits = service.getFormattingEditsForDocument(fileName, {
      // The service only applies the spacing rules that the settings object names, so start from the defaults.
      ...ts.getDefaultFormatCodeSettings(newlineOf(text)),
      indentSize: size,
      tabSize: size,
      convertTabsToSpaces: true,
      newLineCharacter: newlineOf(text),
      indentStyle: ts.IndentStyle.Smart,
      trimTrailingWhitespace: true,
      // Leave semicolons as the author wrote them.
      semicolons: ts.SemicolonPreference.Ignore,
    });
    let out = text;
    // Apply from the end so earlier offsets stay valid.
    for (const edit of [...edits].sort((a, b) => b.span.start - a.span.start)) {
      out = out.slice(0, edit.span.start) + edit.newText + out.slice(edit.span.start + edit.span.length);
    }
    return out;
  } finally {
    service.dispose();
  }
}
