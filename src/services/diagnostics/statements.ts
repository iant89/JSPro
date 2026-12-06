import ts from "typescript";
import type { Diagnostic, SourceRange, StatementClassification, StatementInfo } from "../../types/diagnostics";
import type { FileId } from "../../types/ids";
import { normalizeText } from "./DiagnosticFingerprint";

/**
 * Statement analysis for the Compiler worker. Walks the TypeScript AST, so a statement is a
 * syntax node (possibly spanning many lines, or sharing a line with others), never a physical line.
 * Imports `typescript`: keep it in the worker.
 */

/** Non-`Statement` kinds that are still statements or declarations in a program's body. */
const DECLARATION_KINDS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.ClassDeclaration,
  ts.SyntaxKind.InterfaceDeclaration,
  ts.SyntaxKind.TypeAliasDeclaration,
  ts.SyntaxKind.EnumDeclaration,
  ts.SyntaxKind.ModuleDeclaration,
  ts.SyntaxKind.ImportDeclaration,
  ts.SyntaxKind.ImportEqualsDeclaration,
  ts.SyntaxKind.ExportDeclaration,
  ts.SyntaxKind.ExportAssignment,
  ts.SyntaxKind.NamespaceExportDeclaration,
]);

/** Blocks are containers (their children are listed) and `;` alone says nothing, so both are left out. */
function isListedStatement(node: ts.Node): boolean {
  if (node.kind === ts.SyntaxKind.Block || node.kind === ts.SyntaxKind.EmptyStatement) return false;
  return (
    (node.kind >= ts.SyntaxKind.FirstStatement && node.kind <= ts.SyntaxKind.LastStatement) ||
    DECLARATION_KINDS.has(node.kind)
  );
}

const PREVIEW_LIMIT = 80;

/** `SyntaxKind[kind]` returns range markers (FirstStatement) for kinds that share a value; map them back. */
function kindName(kind: ts.SyntaxKind): string {
  if (kind === ts.SyntaxKind.VariableStatement) return "VariableStatement";
  if (kind === ts.SyntaxKind.DebuggerStatement) return "DebuggerStatement";
  return ts.SyntaxKind[kind] ?? "Unknown";
}

function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  // A zero-width diagnostic (a missing token) counts when it sits inside the statement.
  if (bEnd === bStart) return bStart >= aStart && bStart <= aEnd;
  return bStart < aEnd && bEnd > aStart;
}

interface Found {
  node: ts.Node;
  depth: number;
}

function collect(sf: ts.SourceFile): Found[] {
  const found: Found[] = [];
  const visit = (node: ts.Node, depth: number) => {
    const listed = isListedStatement(node);
    if (listed) found.push({ node, depth });
    ts.forEachChild(node, (child) => visit(child, listed ? depth + 1 : depth));
  };
  ts.forEachChild(sf, (child) => visit(child, 0));
  return found;
}

/**
 * Statements of one file with exact ranges, in source order (a container precedes its children).
 *
 * Classification, strongest first:
 * - "Contains Syntax Error": a parser error lies inside the statement (nested statements included).
 * - "Cannot Confidently Classify": the file has a syntax error earlier in the source. The parser
 *   recovers from errors by guessing, so what follows may not be what the author wrote.
 * - "Contains Warning": any other error or warning (type errors, unused code, empty blocks) lies
 *   inside the statement. Information-only diagnostics do not change the classification.
 * - "Parsed Successfully": none of the above. This says the text parsed, not that it is correct.
 *
 * `diagnostics` must belong to this file. `diagnosticIds` lists every diagnostic inside the range.
 */
export function analyzeStatements(
  sf: ts.SourceFile,
  fileId: FileId,
  diagnostics: readonly Diagnostic[],
): StatementInfo[] {
  const syntaxErrors = diagnostics.filter((d) => d.source === "parser" && d.category === "error");
  const firstSyntaxErrorStart = syntaxErrors.reduce(
    (min, d) => Math.min(min, d.startOffset ?? Number.POSITIVE_INFINITY),
    Number.POSITIVE_INFINITY,
  );
  const seen = new Map<string, number>();
  const out: StatementInfo[] = [];
  for (const { node, depth } of collect(sf)) {
    const start = node.getStart(sf);
    const end = node.end;
    const a = sf.getLineAndCharacterOfPosition(start);
    const b = sf.getLineAndCharacterOfPosition(end);
    const range: SourceRange = {
      startOffset: start,
      endOffset: end,
      startLine: a.line + 1,
      startColumn: a.character + 1,
      endLine: b.line + 1,
      endColumn: b.character + 1,
    };
    const inside = diagnostics.filter((d) => overlaps(start, end, d.startOffset ?? -1, d.endOffset ?? -1));
    let classification: StatementClassification;
    if (inside.some((d) => d.source === "parser" && d.category === "error")) classification = "Contains Syntax Error";
    else if (start >= firstSyntaxErrorStart) classification = "Cannot Confidently Classify";
    else if (inside.some((d) => d.category === "error" || d.category === "warning")) classification = "Contains Warning";
    else classification = "Parsed Successfully";

    // Stable across edits elsewhere in the file: kind + text, numbered by occurrence.
    const key = `${kindName(node.kind)}:${hashText(normalizeText(node.getText(sf), 500))}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    out.push({
      id: `${fileId}:${key}:${n}`,
      fileId,
      kind: kindName(node.kind),
      preview: normalizeText(node.getText(sf).split(/\r?\n/, 1)[0] ?? "", PREVIEW_LIMIT),
      range,
      depth,
      classification,
      diagnosticIds: inside.map((d) => d.id),
    });
  }
  return out;
}
