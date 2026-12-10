import ts from "typescript";
import type { Diagnostic, DiagnosticCategory, DiagnosticSource, StatementInfo } from "../../types/diagnostics";
import type { FileId } from "../../types/ids";
import type { CompletionItem, VirtualFile } from "../../types/protocol";
import { diagnosticFingerprint, looseDiagnosticFingerprint, normalizeText } from "./DiagnosticFingerprint";
import { analyzeStatements } from "./statements";
import { LIB_DIR, LibCache, ROOT_LIBS, type LibLoader, defaultLibLoader } from "./libs";

/**
 * Diagnostics for the Compiler worker: a LanguageService over an in-memory copy of the project.
 * One of the few modules (with transpile.ts and compiler.worker.ts) that imports `typescript`.
 */

const SCRIPT_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs"] as const;

export function isCheckable(path: string): boolean {
  return SCRIPT_EXTENSIONS.some((ext) => path.endsWith(ext));
}

/**
 * Codes dropped because they are artifacts of the virtual project, not mistakes in it:
 * 7026 is JSX without `JSX.IntrinsicElements` (no `@types/react` is available).
 */
const SUPPRESSED_CODES = new Set([7026]);

const JAVASCRIPT_EXTENSIONS = [".js", ".jsx", ".mjs", ".cjs"] as const;

const JAVASCRIPT_SUPPRESSED_CODES = new Set([
  7006,  // Parameter implicitly has an 'any' type
  7019,  // Rest parameter implicitly has an 'any[]' type
  18046, // Variable is of type 'unknown'
]);

function isJavaScriptFile(path: string): boolean {
  return JAVASCRIPT_EXTENSIONS.some((ext) => path.endsWith(ext));
}

/** Unresolved bare/URL imports cannot be fixed in a browser-only project; they stay visible as information. */
const UNRESOLVED_MODULE_CODES = new Set([2307, 7016]);

const COMPILER_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.React,
  lib: [...ROOT_LIBS],
  allowJs: true,
  checkJs: true,
  noImplicitAny: false,
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  allowImportingTsExtensions: true,
  types: [],
  isolatedModules: true,
};

interface Entry {
  fileId: FileId;
  content: string;
  version: number;
}

export interface AnalyzeOutput {
  diagnostics: Diagnostic[];
  /** Empty unless statements were requested. */
  statements: StatementInfo[];
}

export class AnalysisSession {
  private readonly entries = new Map<string, Entry>(); // key: "/" + path
  private projectVersion = 0;
  private service: ts.LanguageService | null = null;
  private readonly libs: LibCache;

  constructor(libLoader: LibLoader = defaultLibLoader) {
    this.libs = new LibCache(libLoader);
  }

  /** Replaces the virtual file system. Unchanged files keep their version so TS reuses its work. */
  setFiles(files: readonly VirtualFile[]): void {
    const next = new Map<string, Entry>();
    let changed = false;
    for (const f of files) {
      const key = `/${f.path}`;
      const prev = this.entries.get(key);
      if (prev && prev.content === f.content && prev.fileId === f.fileId) next.set(key, prev);
      else {
        changed = true;
        next.set(key, { fileId: f.fileId as FileId, content: f.content, version: (prev?.version ?? 0) + 1 });
      }
    }
    if (next.size !== this.entries.size) changed = true;
    this.entries.clear();
    for (const [k, v] of next) this.entries.set(k, v);
    if (changed) this.projectVersion++;
  }

  /**
   * Makes `file` current without touching other files (completion runs between debounced syncs).
   * Content is kept as given; an unchanged file keeps its version so TS reuses its work.
   */
  upsertFile(file: VirtualFile): string {
    const key = `/${file.path}`;
    const prev = this.entries.get(key);
    if (!prev || prev.content !== file.content || prev.fileId !== file.fileId) {
      this.entries.set(key, { fileId: file.fileId as FileId, content: file.content, version: (prev?.version ?? 0) + 1 });
      this.projectVersion++;
    }
    return key;
  }

  async completions(
    file: VirtualFile,
    position: number,
    triggerCharacter?: string,
  ): Promise<{ items: CompletionItem[]; isMemberCompletion: boolean }> {
    if (!isCheckable(file.path)) return { items: [], isMemberCompletion: false };
    await this.libs.load();
    const key = this.upsertFile(file);
    const service = this.ensureService();
    const options: ts.GetCompletionsAtPositionOptions = {
      includeCompletionsWithInsertText: true,
      includeCompletionsForModuleExports: false,
      includeExternalModuleExports: false,
      useLabelDetailsInCompletionEntries: false,
      ...(isTriggerCharacter(triggerCharacter) ? { triggerCharacter } : {}),
    };
    const info = service.getCompletionsAtPosition(key, Math.max(0, Math.min(position, file.content.length)), options);
    if (!info) return { items: [], isMemberCompletion: false };
    const items: CompletionItem[] = info.entries.map((e) => {
      const span = e.replacementSpan;
      return {
        name: e.name,
        kind: e.kind,
        sortText: e.sortText,
        ...(e.insertText !== undefined && e.insertText !== e.name ? { insertText: e.insertText } : {}),
        ...(span ? { replaceStart: span.start, replaceEnd: span.start + span.length } : {}),
        ...(e.source ? { source: e.source } : {}),
        ...(e.kindModifiers?.includes("optional") ? { optional: true } : {}),
        ...(e.kindModifiers?.includes("deprecated") ? { deprecated: true } : {}),
      };
    });
    return { items, isMemberCompletion: info.isMemberCompletion };
  }

  async completionDetails(
    file: VirtualFile,
    position: number,
    name: string,
    source?: string,
  ): Promise<{ display: string; documentation: string }> {
    await this.libs.load();
    const key = this.upsertFile(file);
    const service = this.ensureService();
    const d = service.getCompletionEntryDetails(key, position, name, undefined, source, undefined, undefined);
    if (!d) return { display: "", documentation: "" };
    return {
      display: ts.displayPartsToString(d.displayParts),
      documentation: ts.displayPartsToString(d.documentation),
    };
  }

  async analyze(fileIds: readonly string[], includeStatements = false): Promise<AnalyzeOutput> {
    await this.libs.load();
    const service = this.ensureService();
    const wanted = new Set(fileIds);
    const diagnostics: Diagnostic[] = [];
    const statements: StatementInfo[] = [];
    for (const [key, entry] of this.entries) {
      if (!wanted.has(entry.fileId) || !isCheckable(key)) continue;
      const found = this.analyzeFile(service, key, entry);
      diagnostics.push(...found);
      if (includeStatements) {
        const sourceFile = service.getProgram()?.getSourceFile(key);
        if (sourceFile) statements.push(...analyzeStatements(sourceFile, entry.fileId, found));
      }
    }
    return { diagnostics, statements };
  }

  private ensureService(): ts.LanguageService {
    if (this.service) return this.service;
    const host: ts.LanguageServiceHost = {
      getCompilationSettings: () => COMPILER_OPTIONS,
      getProjectVersion: () => String(this.projectVersion),
      getScriptFileNames: () => [...this.entries.keys()].filter(isCheckable),
      getScriptVersion: (name) => String(this.entries.get(name)?.version ?? 0),
      getScriptSnapshot: (name) => {
        const text = this.read(name);
        return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
      },
      getCurrentDirectory: () => "/",
      getDefaultLibFileName: () => `${LIB_DIR}lib.d.ts`,
      fileExists: (name) => this.read(name) !== undefined,
      readFile: (name) => this.read(name),
      directoryExists: (dir) => {
        const prefix = dir.endsWith("/") ? dir : `${dir}/`;
        return dir === "/" || [...this.entries.keys()].some((k) => k.startsWith(prefix));
      },
      getDirectories: () => [],
      useCaseSensitiveFileNames: () => true,
    };
    this.service = ts.createLanguageService(host, ts.createDocumentRegistry());
    return this.service;
  }

  private read(name: string): string | undefined {
    const entry = this.entries.get(name);
    if (entry) return entry.content;
    if (name.startsWith(LIB_DIR)) return this.libs.get(name.slice(LIB_DIR.length));
    return undefined;
  }

  private analyzeFile(service: ts.LanguageService, key: string, entry: Entry): Diagnostic[] {
    const program = service.getProgram();
    const sourceFile = program?.getSourceFile(key);
    if (!sourceFile) return [];
    const out: Diagnostic[] = [];
    const seen = new Map<string, number>();

    const push = (
      source: DiagnosticSource,
      category: DiagnosticCategory,
      code: string | undefined,
      message: string,
      start: number,
      end: number,
    ) => {
      const range = rangeOf(sourceFile, start, end);
      const fingerprintInput = {
        category,
        ...(code !== undefined ? { code } : {}),
        fileId: entry.fileId,
        message,
        enclosingText: enclosingText(sourceFile, start),
        startLine: range.startLine,
      };
      const fingerprint = diagnosticFingerprint(fingerprintInput);
      // Identical diagnostics (same fingerprint) get distinct ids by occurrence.
      const n = (seen.get(fingerprint) ?? 0) + 1;
      seen.set(fingerprint, n);
      out.push({
        id: `${fingerprint}:${n}`,
        fileId: entry.fileId,
        ...(code !== undefined ? { code } : {}),
        category,
        message,
        source,
        ...range,
        fingerprint,
        looseFingerprint: looseDiagnosticFingerprint(fingerprintInput),
      });
    };

    const fromTs = (source: DiagnosticSource, d: ts.Diagnostic, forced?: DiagnosticCategory) => {
      if (SUPPRESSED_CODES.has(d.code)) return;
      // Suppress TypeScript-specific type inference diagnostics in JavaScript files.
      if (isJavaScriptFile(key) && JAVASCRIPT_SUPPRESSED_CODES.has(d.code)) {
        return;
      }

      const start = d.start ?? 0;
      const end = start + (d.length ?? 0);
      let category = forced ?? mapCategory(d.category);

      if (UNRESOLVED_MODULE_CODES.has(d.code) && !isRelativeSpecifierAt(sourceFile, start)) {
        category = "information";
      }

      push(source,category,`TS${d.code}`,ts.flattenDiagnosticMessageText(d.messageText, "\n"),start,end);
    };

    for (const d of service.getSyntacticDiagnostics(key)) fromTs("parser", d);
    for (const d of service.getSemanticDiagnostics(key)) fromTs("semantic", d);
    // Unused locals/imports and unreachable code come from the checker's suggestion channel.
    for (const d of service.getSuggestionDiagnostics(key)) {
      if (d.reportsUnnecessary) fromTs("heuristic", d, "warning");
    }
    for (const block of findEmptyBlocks(sourceFile)) {
      push("heuristic", "warning", undefined, "Empty block.", block.getStart(sourceFile), block.end);
    }
    return out.sort((a, b) => (a.startOffset ?? 0) - (b.startOffset ?? 0) || a.id.localeCompare(b.id));
  }
}

const TRIGGER_CHARACTERS = new Set([".", '"', "'", "`", "/", "@", "<", "#", " "]);
function isTriggerCharacter(c: string | undefined): c is ts.CompletionsTriggerCharacter {
  return c !== undefined && TRIGGER_CHARACTERS.has(c);
}

function mapCategory(c: ts.DiagnosticCategory): DiagnosticCategory {
  if (c === ts.DiagnosticCategory.Error) return "error";
  if (c === ts.DiagnosticCategory.Warning) return "warning";
  return "information";
}

function rangeOf(sf: ts.SourceFile, start: number, end: number) {
  const a = sf.getLineAndCharacterOfPosition(start);
  const b = sf.getLineAndCharacterOfPosition(Math.max(start, end));
  return {
    startOffset: start,
    endOffset: Math.max(start, end),
    startLine: a.line + 1,
    startColumn: a.character + 1,
    endLine: b.line + 1,
    endColumn: b.character + 1,
  };
}

function isRelativeSpecifierAt(sf: ts.SourceFile, pos: number): boolean {
  const text = sf.text.slice(pos + 1, pos + 3); // skip the opening quote
  return text.startsWith("./") || text.startsWith("..");
}

const STATEMENT_LIKE = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.ClassDeclaration,
  ts.SyntaxKind.InterfaceDeclaration,
  ts.SyntaxKind.TypeAliasDeclaration,
  ts.SyntaxKind.EnumDeclaration,
  ts.SyntaxKind.ModuleDeclaration,
  ts.SyntaxKind.ImportDeclaration,
  ts.SyntaxKind.ExportDeclaration,
  ts.SyntaxKind.ExportAssignment,
]);

function isStatementLike(node: ts.Node): boolean {
  if (node.kind === ts.SyntaxKind.Block) return false;
  return (
    (node.kind >= ts.SyntaxKind.FirstStatement && node.kind <= ts.SyntaxKind.LastStatement) ||
    STATEMENT_LIKE.has(node.kind)
  );
}

/** Text of the innermost statement or declaration containing `pos`, or of its line when there is none. */
export function enclosingText(sf: ts.SourceFile, pos: number): string {
  let best: ts.Node | undefined;
  let node: ts.Node = sf;
  for (;;) {
    const next: ts.Node | undefined = ts.forEachChild(node, (child) =>
      child.getStart(sf) <= pos && pos < child.end ? child : undefined,
    );
    if (!next) break;
    if (isStatementLike(next)) best = next;
    node = next;
  }
  if (best) return normalizeText(best.getText(sf));
  const { line } = sf.getLineAndCharacterOfPosition(pos);
  const starts = sf.getLineStarts();
  return normalizeText(sf.text.slice(starts[line] ?? 0, starts[line + 1] ?? sf.text.length));
}

const BLOCK_PARENTS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.TryStatement,
  ts.SyntaxKind.CatchClause,
  ts.SyntaxKind.Block,
]);

/** Empty `{}` bodies of control flow, try/catch/finally and bare blocks. Function bodies (no-ops) and blocks with comments are fine. */
export function findEmptyBlocks(sf: ts.SourceFile): ts.Block[] {
  const found: ts.Block[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isBlock(node) && node.statements.length === 0 && node.parent && BLOCK_PARENTS.has(node.parent.kind)) {
      const inner = sf.text.slice(node.getStart(sf) + 1, node.end - 1);
      if (inner.trim() === "") found.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}
