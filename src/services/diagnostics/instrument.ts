import ts from "typescript";
import type { InstrumentSite } from "../../types/protocol";

/**
 * Debugger instrumentation (P5-01). A `before` custom transformer for `ts.transpileModule`: it runs on
 * the original TS/TSX/JS tree, so positions are original-source line/column, and TypeScript then
 * erases types and lowers JSX as usual. Compiler worker only; never import this on the main thread.
 *
 * Emitted calls (the runtime object is the global `__jspro`, installed by the trace runtime, P5-02):
 *   __jspro.step(site, activation|null, () => [locals...])  before each statement
 *   const __jspro_a = __jspro.enter(site, () => [params...]) at the top of each function body
 *   try { ... } finally { __jspro.exit(__jspro_a) }
 *   return __jspro.ret(__jspro_a, value)                     records the return value
 *   await/yield -> __jspro.resume(a, await __jspro.suspend(a, v))   depth pops while suspended
 *   catch (e) { __jspro.rethrow(e, a); ... }                 user code can never swallow the step-cap sentinel
 * A local that may be in its temporal dead zone (or an import TypeScript erased anyway) is read as
 * `__jspro.T(() => name)`: T calls the reader in a try/catch and returns `__jspro.U` ("unavailable")
 * instead of throwing.
 */

export interface InstrumentContext {
  sites: InstrumentSite[];
  /** At most this many locals are listed per site (innermost scopes first). */
  maxLocals: number;
}

export const DEFAULT_MAX_LOCALS = 32;

export function createInstrumentContext(maxLocals = DEFAULT_MAX_LOCALS): InstrumentContext {
  return { sites: [], maxLocals };
}

interface Decl {
  /** let/const/class/import: reading before initialisation throws. */
  lexical: boolean;
  /** Source position after which the declaration has certainly run, in its own function. */
  end: number;
  /** Always read defensively (imports, switch-case lexicals). */
  alwaysSafe: boolean;
}

interface Scope {
  fnLevel: number;
  decls: Map<string, Decl>;
}

interface FnInfo {
  /** Has a `__jspro_a` activation in scope. */
  wrapped: boolean;
}

const ACT = "__jspro_a";
const ERR = "__jspro_e";
const f = ts.factory;

function bindingNames(name: ts.BindingName, out: string[]): void {
  if (ts.isIdentifier(name)) {
    out.push(name.text);
  } else {
    for (const el of name.elements) if (!ts.isOmittedExpression(el)) bindingNames(el.name, out);
  }
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((m) => m.kind === kind) ?? false);
}

/** `var` names declared anywhere in `node`, not crossing function, class or namespace boundaries. */
function collectVars(node: ts.Node, out: string[]): void {
  if (ts.isFunctionLike(node) || ts.isClassLike(node) || ts.isModuleDeclaration(node) || ts.isTypeNode(node)) return;
  if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.BlockScoped) === 0) {
    for (const d of node.declarations) bindingNames(d.name, out);
  }
  ts.forEachChild(node, (c) => collectVars(c, out));
}

function isLexicalList(list: ts.VariableDeclarationList): boolean {
  return (list.flags & ts.NodeFlags.BlockScoped) !== 0;
}

/**
 * Identifier texts the file uses in value positions (types, import clauses and property names
 * excluded). An import whose name never appears here is type-only in practice and TypeScript erases
 * it, so it is not listed as a local: reading it could pick up a same-named global (`Response`,
 * `Event`, `Node`...) and show a value that was never the import's.
 */
function valueReferences(root: ts.SourceFile): Set<string> {
  const out = new Set<string>();
  const walk = (node: ts.Node): void => {
    if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isImportDeclaration(node)) return;
    if (ts.isHeritageClause(node) && node.token === ts.SyntaxKind.ImplementsKeyword) return;
    if (ts.isIdentifier(node)) {
      const p = node.parent;
      const isPropertyName =
        (ts.isPropertyAccessExpression(p) && p.name === node) ||
        (ts.isPropertyAssignment(p) && p.name === node) ||
        (ts.isQualifiedName(p) && p.right === node);
      if (!isPropertyName) out.add(node.text);
      return;
    }
    ts.forEachChild(node, walk);
  };
  walk(root);
  return out;
}

/** Names a statement list declares in its own (block) scope. `var`s are hoisted separately. */
function declareStatements(stmts: readonly ts.Statement[], decls: Map<string, Decl>, alwaysSafe: boolean, valueRefs?: Set<string>): void {
  const add = (name: string, d: Decl): void => {
    if (!name.startsWith("__jspro")) decls.set(name, d);
  };
  const addImport = (name: string, end: number): void => {
    if (valueRefs === undefined || valueRefs.has(name)) add(name, { lexical: true, end, alwaysSafe: true });
  };
  for (const s of stmts) {
    if (hasModifier(s, ts.SyntaxKind.DeclareKeyword)) continue;
    if (ts.isVariableStatement(s)) {
      if (!isLexicalList(s.declarationList)) continue;
      const names: string[] = [];
      for (const d of s.declarationList.declarations) bindingNames(d.name, names);
      for (const n of names) add(n, { lexical: true, end: s.end, alwaysSafe });
    } else if (ts.isClassDeclaration(s) && s.name) {
      add(s.name.text, { lexical: true, end: s.end, alwaysSafe });
    } else if (ts.isEnumDeclaration(s)) {
      add(s.name.text, { lexical: true, end: s.end, alwaysSafe });
    } else if (ts.isFunctionDeclaration(s) && s.name && s.body) {
      add(s.name.text, { lexical: false, end: s.end, alwaysSafe: false });
    } else if (ts.isImportDeclaration(s) && s.importClause && !s.importClause.isTypeOnly) {
      const c = s.importClause;
      if (c.name) addImport(c.name.text, s.end);
      const nb = c.namedBindings;
      if (nb && ts.isNamespaceImport(nb)) addImport(nb.name.text, s.end);
      else if (nb) for (const el of nb.elements) if (!el.isTypeOnly) addImport(el.name.text, s.end);
    }
  }
}

function paramNames(params: readonly ts.ParameterDeclaration[]): string[] {
  const out: string[] = [];
  for (const p of params) {
    if (ts.isIdentifier(p.name) && p.name.text === "this") continue;
    bindingNames(p.name, out);
  }
  return out.filter((n) => !n.startsWith("__jspro"));
}

function shouldStep(s: ts.Statement): boolean {
  if (
    ts.isFunctionDeclaration(s) ||
    ts.isImportDeclaration(s) ||
    ts.isImportEqualsDeclaration(s) ||
    ts.isExportDeclaration(s) ||
    ts.isInterfaceDeclaration(s) ||
    ts.isTypeAliasDeclaration(s) ||
    ts.isModuleDeclaration(s) ||
    ts.isEmptyStatement(s) ||
    ts.isBlock(s) ||
    ts.isNotEmittedStatement(s)
  ) {
    return false;
  }
  return !hasModifier(s, ts.SyntaxKind.DeclareKeyword);
}

function isDirective(s: ts.Statement): boolean {
  return ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression);
}

export function instrumentTransformer(path: string, ctx: InstrumentContext): ts.TransformerFactory<ts.SourceFile> {
  return (tctx) => {
    let sf!: ts.SourceFile;
    const scopes: Scope[] = [];
    const fns: FnInfo[] = [];
    const classes: { name: string; derived: boolean }[] = [];
    let nameHint: string | undefined;

    const jspro = (method: string): ts.Expression => f.createPropertyAccessExpression(f.createIdentifier("__jspro"), method);
    const call = (method: string, args: ts.Expression[]): ts.CallExpression => f.createCallExpression(jspro(method), undefined, args);
    const activation = (): ts.Expression => (fns.at(-1)?.wrapped ? f.createIdentifier(ACT) : f.createNull());
    const loc = (pos: number): { line: number; column: number } => {
      const lc = sf.getLineAndCharacterOfPosition(pos);
      return { line: lc.line + 1, column: lc.character + 1 };
    };

    function register(
      kind: InstrumentSite["kind"],
      start: number,
      end: number,
      names: string[],
      functionName?: string,
      omittedNames = 0,
    ): number {
      const a = loc(start);
      const b = loc(end);
      const id = ctx.sites.length;
      ctx.sites.push({
        id,
        kind,
        path,
        line: a.line,
        column: a.column,
        endLine: b.line,
        endColumn: b.column,
        names,
        ...(omittedNames > 0 ? { omittedNames } : {}),
        ...(functionName !== undefined ? { functionName } : {}),
      });
      return id;
    }

    /** Names visible at `pos` (innermost first, shadowed names dropped) and which need a defensive read. */
    function visibleAt(pos: number): { names: string[]; safe: Set<string>; omitted: number } {
      const level = scopes.at(-1)?.fnLevel ?? 0;
      const names: string[] = [];
      const safe = new Set<string>();
      const seen = new Set<string>();
      let omitted = 0;
      for (let i = scopes.length - 1; i >= 0; i--) {
        const sc = scopes[i] as Scope;
        for (const [name, d] of sc.decls) {
          if (seen.has(name)) continue;
          seen.add(name);
          if (names.length >= ctx.maxLocals) {
            omitted++;
            continue;
          }
          names.push(name);
          if (d.lexical && (d.alwaysSafe || sc.fnLevel < level || d.end > pos)) safe.add(name);
        }
      }
      return { names, safe, omitted };
    }

    function thunk(names: string[], safe: Set<string>): ts.Expression {
      const reads = names.map((n) => {
        const read = f.createIdentifier(n);
        if (!safe.has(n)) return read;
        return call("T", [f.createArrowFunction(undefined, undefined, [], undefined, f.createToken(ts.SyntaxKind.EqualsGreaterThanToken), read)]);
      });
      return f.createArrowFunction(undefined, undefined, [], undefined, f.createToken(ts.SyntaxKind.EqualsGreaterThanToken), f.createArrayLiteralExpression(reads));
    }

    function stepFor(node: ts.Node): ts.Statement {
      const start = node.getStart(sf);
      const { names, safe, omitted } = visibleAt(start);
      const id = register("statement", start, node.end, names, undefined, omitted);
      const args: ts.Expression[] = [f.createNumericLiteral(id), activation()];
      if (names.length > 0) args.push(thunk(names, safe));
      return f.createExpressionStatement(call("step", args));
    }

    function visitStatements(stmts: readonly ts.Statement[]): ts.Statement[] {
      const out: ts.Statement[] = [];
      let prologue = true;
      for (const s of stmts) {
        if (prologue && isDirective(s)) {
          out.push(s);
          continue;
        }
        prologue = false;
        // The step is built first so site ids follow source order.
        const step = shouldStep(s) ? stepFor(s) : undefined;
        const v = visitor(s) as ts.Statement;
        if (step) out.push(step);
        out.push(v);
      }
      return out;
    }

    /** Embedded statements (`if (x) y();`) gain a block so a step can precede them. */
    function visitEmbedded(child: ts.Statement, keepElseIf: boolean, loop?: ts.Statement): ts.Statement {
      if (keepElseIf && ts.isIfStatement(child)) return visitor(child) as ts.Statement;
      if (ts.isLabeledStatement(child)) return visitor(child) as ts.Statement;
      // A loop whose body would run no step (`while (true) {}`, `for (;;);`) gets one tick per
      // iteration from the loop's own location, otherwise it could never reach the step cap.
      const bodyRunsNoStep = (c: ts.Statement): boolean => ts.isEmptyStatement(c) || (ts.isBlock(c) && !c.statements.some(shouldStep));
      if (ts.isBlock(child)) {
        const v = visitor(child) as ts.Block;
        return loop && bodyRunsNoStep(child) ? f.updateBlock(v, [stepFor(loop), ...v.statements]) : v;
      }
      const step = shouldStep(child) ? stepFor(child) : undefined;
      const v = visitor(child) as ts.Statement;
      if (step) return f.createBlock([step, v], true);
      return loop && bodyRunsNoStep(child) ? f.createBlock([stepFor(loop)], true) : v;
    }

    function withScope<T>(decls: Map<string, Decl>, fnLevel: number, body: () => T): T {
      scopes.push({ fnLevel, decls });
      try {
        return body();
      } finally {
        scopes.pop();
      }
    }

    const level = (): number => scopes.at(-1)?.fnLevel ?? 0;

    function functionName(node: ts.FunctionLikeDeclaration): string {
      const own = node.name;
      let base: string | undefined;
      if (ts.isConstructorDeclaration(node)) base = "constructor";
      else if (own) base = ts.isIdentifier(own) || ts.isStringLiteral(own) || ts.isNumericLiteral(own) || ts.isPrivateIdentifier(own) ? own.text : "<computed>";
      else base = nameHint;
      if (ts.isGetAccessor(node)) base = `get ${base ?? ""}`;
      else if (ts.isSetAccessor(node)) base = `set ${base ?? ""}`;
      const cls = classes.at(-1);
      if (cls && (ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node) || ts.isAccessor(node)) && cls.name !== "") {
        return `${cls.name}.${base ?? "<anonymous>"}`;
      }
      return base ?? "<anonymous>";
    }

    function visitFunction(node: ts.FunctionLikeDeclaration): ts.Node {
      const body = node.body;
      if (!body) return ts.visitEachChild(node, visitor, tctx);

      const cls = classes.at(-1);
      const derivedCtorWithParamProps =
        ts.isConstructorDeclaration(node) && cls?.derived === true && node.parameters.some((p) => ts.getModifiers(p)?.length);
      const wrapped = !derivedCtorWithParamProps;

      const decls = new Map<string, Decl>();
      for (const n of paramNames(node.parameters)) decls.set(n, { lexical: false, end: 0, alwaysSafe: false });
      if (ts.isFunctionExpression(node) && node.name) decls.set(node.name.text, { lexical: false, end: 0, alwaysSafe: false });
      if (ts.isBlock(body)) {
        const vars: string[] = [];
        collectVars(body, vars);
        for (const v of vars) if (!v.startsWith("__jspro")) decls.set(v, { lexical: false, end: 0, alwaysSafe: false });
        declareStatements(body.statements, decls, false);
      }

      const fname = functionName(node);
      const hint = nameHint;
      nameHint = undefined;
      const params = paramNames(node.parameters);
      const fnSite = register("function", node.getStart(sf), node.end, params, fname);

      return withScope(decls, level() + 1, () => {
        fns.push({ wrapped });
        try {
          let stmts: ts.Statement[];
          let directives: ts.Statement[] = [];
          if (ts.isBlock(body)) {
            const all = visitStatements(body.statements);
            let n = 0;
            while (n < body.statements.length && isDirective(body.statements[n] as ts.Statement)) n++;
            directives = all.slice(0, n);
            stmts = all.slice(n);
          } else {
            const expr = visitor(body) as ts.Expression;
            stmts = [stepFor(body), f.createReturnStatement(wrapped ? call("ret", [f.createIdentifier(ACT), expr]) : expr)];
          }
          let newBody: ts.Block;
          if (wrapped) {
            const enterArgs: ts.Expression[] = [f.createNumericLiteral(fnSite)];
            if (params.length > 0) enterArgs.push(thunk(params, new Set()));
            const enter = f.createVariableStatement(
              undefined,
              f.createVariableDeclarationList([f.createVariableDeclaration(ACT, undefined, undefined, call("enter", enterArgs))], ts.NodeFlags.Const),
            );
            const guarded = f.createTryStatement(
              f.createBlock(stmts, true),
              undefined,
              f.createBlock([f.createExpressionStatement(call("exit", [f.createIdentifier(ACT)]))], true),
            );
            newBody = f.createBlock([...directives, enter, guarded], true);
          } else {
            newBody = f.createBlock([...directives, ...stmts], true);
          }
          nameHint = hint;
          return ts.visitEachChild(node, (child) => (child === body ? newBody : visitor(child)), tctx);
        } finally {
          fns.pop();
        }
      });
    }

    function visitCatch(node: ts.CatchClause): ts.CatchClause {
      const decls = new Map<string, Decl>();
      const names: string[] = [];
      if (node.variableDeclaration) bindingNames(node.variableDeclaration.name, names);
      for (const n of names) decls.set(n, { lexical: false, end: 0, alwaysSafe: false });
      const block = withScope(decls, level(), () => visitor(node.block) as ts.Block);
      const binding = node.variableDeclaration?.name;
      const prefix: ts.Statement[] = [];
      let local: string;
      let decl: ts.VariableDeclaration;
      if (binding && ts.isIdentifier(binding)) {
        local = binding.text;
        decl = f.createVariableDeclaration(local);
      } else {
        local = ERR;
        decl = f.createVariableDeclaration(ERR);
      }
      prefix.push(f.createExpressionStatement(call("rethrow", [f.createIdentifier(local), activation()])));
      if (binding && !ts.isIdentifier(binding)) {
        prefix.push(
          f.createVariableStatement(
            undefined,
            f.createVariableDeclarationList([f.createVariableDeclaration(binding, undefined, undefined, f.createIdentifier(ERR))], ts.NodeFlags.Let),
          ),
        );
      }
      return f.updateCatchClause(node, decl, f.updateBlock(block, [...prefix, ...block.statements]));
    }

    function visitor(node: ts.Node): ts.Node {
      if (ts.isTypeNode(node)) return node;
      switch (node.kind) {
        case ts.SyntaxKind.InterfaceDeclaration:
        case ts.SyntaxKind.TypeAliasDeclaration:
        case ts.SyntaxKind.ModuleDeclaration:
          return node;
        case ts.SyntaxKind.FunctionDeclaration:
        case ts.SyntaxKind.FunctionExpression:
        case ts.SyntaxKind.ArrowFunction:
        case ts.SyntaxKind.MethodDeclaration:
        case ts.SyntaxKind.Constructor:
        case ts.SyntaxKind.GetAccessor:
        case ts.SyntaxKind.SetAccessor:
          return visitFunction(node as ts.FunctionLikeDeclaration);
        case ts.SyntaxKind.Block: {
          const block = node as ts.Block;
          const decls = new Map<string, Decl>();
          declareStatements(block.statements, decls, false);
          return withScope(decls, level(), () => f.updateBlock(block, visitStatements(block.statements)));
        }
        case ts.SyntaxKind.CaseBlock: {
          const cb = node as ts.CaseBlock;
          const decls = new Map<string, Decl>();
          declareStatements(
            cb.clauses.flatMap((c) => [...c.statements]),
            decls,
            true,
          );
          return withScope(decls, level(), () => ts.visitEachChild(cb, visitor, tctx));
        }
        case ts.SyntaxKind.CaseClause: {
          const c = node as ts.CaseClause;
          return f.updateCaseClause(c, visitor(c.expression) as ts.Expression, visitStatements(c.statements));
        }
        case ts.SyntaxKind.DefaultClause: {
          const c = node as ts.DefaultClause;
          return f.updateDefaultClause(c, visitStatements(c.statements));
        }
        case ts.SyntaxKind.CatchClause:
          return visitCatch(node as ts.CatchClause);
        case ts.SyntaxKind.ForStatement:
        case ts.SyntaxKind.ForInStatement:
        case ts.SyntaxKind.ForOfStatement: {
          const loop = node as ts.ForStatement | ts.ForInStatement | ts.ForOfStatement;
          const init = loop.initializer;
          const decls = new Map<string, Decl>();
          if (init && ts.isVariableDeclarationList(init) && isLexicalList(init)) {
            const names: string[] = [];
            for (const d of init.declarations) bindingNames(d.name, names);
            for (const n of names) decls.set(n, { lexical: true, end: init.end, alwaysSafe: false });
          }
          return withScope(decls, level(), () =>
            ts.visitEachChild(node, (c) => (ts.isStatement(c) ? visitEmbedded(c, false, node as ts.Statement) : visitor(c)), tctx),
          );
        }
        case ts.SyntaxKind.WhileStatement:
        case ts.SyntaxKind.DoStatement:
          return ts.visitEachChild(node, (c) => (ts.isStatement(c) ? visitEmbedded(c, false, node as ts.Statement) : visitor(c)), tctx);
        case ts.SyntaxKind.WithStatement:
          return ts.visitEachChild(node, (c) => (ts.isStatement(c) ? visitEmbedded(c, false) : visitor(c)), tctx);
        case ts.SyntaxKind.IfStatement:
          return ts.visitEachChild(node, (c) => (ts.isStatement(c) ? visitEmbedded(c, c === (node as ts.IfStatement).elseStatement) : visitor(c)), tctx);
        case ts.SyntaxKind.ReturnStatement: {
          const r = node as ts.ReturnStatement;
          if (!r.expression || !fns.at(-1)?.wrapped) return ts.visitEachChild(node, visitor, tctx);
          return f.updateReturnStatement(r, call("ret", [f.createIdentifier(ACT), visitor(r.expression) as ts.Expression]));
        }
        case ts.SyntaxKind.AwaitExpression: {
          const a = node as ts.AwaitExpression;
          if (!fns.at(-1)?.wrapped) return ts.visitEachChild(node, visitor, tctx);
          const inner = visitor(a.expression) as ts.Expression;
          const act = f.createIdentifier(ACT);
          return call("resume", [act, f.updateAwaitExpression(a, call("suspend", [act, inner]))]);
        }
        case ts.SyntaxKind.YieldExpression: {
          const y = node as ts.YieldExpression;
          if (!fns.at(-1)?.wrapped) return ts.visitEachChild(node, visitor, tctx);
          const inner = y.expression ? (visitor(y.expression) as ts.Expression) : f.createIdentifier("undefined");
          const act = f.createIdentifier(ACT);
          return call("resume", [act, f.updateYieldExpression(y, y.asteriskToken, call("suspend", [act, inner]))]);
        }
        case ts.SyntaxKind.ClassDeclaration:
        case ts.SyntaxKind.ClassExpression: {
          const c = node as ts.ClassDeclaration | ts.ClassExpression;
          classes.push({
            name: c.name?.text ?? nameHint ?? "",
            derived: c.heritageClauses?.some((h) => h.token === ts.SyntaxKind.ExtendsKeyword) ?? false,
          });
          nameHint = undefined;
          try {
            return ts.visitEachChild(node, visitor, tctx);
          } finally {
            classes.pop();
          }
        }
        case ts.SyntaxKind.VariableDeclaration:
        case ts.SyntaxKind.PropertyAssignment:
        case ts.SyntaxKind.PropertyDeclaration: {
          const n = node as ts.VariableDeclaration | ts.PropertyAssignment | ts.PropertyDeclaration;
          nameHint = ts.isIdentifier(n.name) || ts.isStringLiteral(n.name) ? n.name.text : undefined;
          try {
            return ts.visitEachChild(node, visitor, tctx);
          } finally {
            nameHint = undefined;
          }
        }
        default:
          return ts.visitEachChild(node, visitor, tctx);
      }
    }

    return (root) => {
      sf = root;
      const decls = new Map<string, Decl>();
      const vars: string[] = [];
      collectVars(root, vars);
      for (const v of vars) if (!v.startsWith("__jspro")) decls.set(v, { lexical: false, end: 0, alwaysSafe: false });
      declareStatements(root.statements, decls, false, valueReferences(root));
      return withScope(decls, 0, () => f.updateSourceFile(root, visitStatements(root.statements)));
    };
  };
}
