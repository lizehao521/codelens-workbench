/**
 * ast.mjs — 双向审查引擎的 TypeScript AST 基础设施。
 *
 * 为什么不用 eslint / ts-morph：流水线要求「本地零额外依赖、CI 秒级完成」，
 * 而 server 已带 typescript 5.9 编译器，直接用它的 Parser（不建 Program，
 * 纯语法树）遍历 600 文件只要 1~2 秒。规则可以完全确定、可单测。
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';

/** 从仓库自带的 server/node_modules 加载 typescript（避免依赖全局安装）。 */
export function loadTypeScript(repoRoot) {
  const req = createRequire(join(repoRoot, 'server', 'package.json'));
  return req('typescript');
}

export const SCRIPT_KINDS = ['.ts', '.tsx', '.mts', '.cts'];

/** 是否是「函数样」节点（含方法、构造器、getter/setter）。 */
export function isFunctionLike(node, ts) {
  const k = node.kind;
  return (
    k === ts.SyntaxKind.FunctionDeclaration ||
    k === ts.SyntaxKind.FunctionExpression ||
    k === ts.SyntaxKind.ArrowFunction ||
    k === ts.SyntaxKind.MethodDeclaration ||
    k === ts.SyntaxKind.Constructor ||
    k === ts.SyntaxKind.GetAccessor ||
    k === ts.SyntaxKind.SetAccessor
  );
}

/** 取函数名，覆盖：function foo / const foo = () => / 类方法 / 属性赋值。 */
export function functionName(fn, ts) {
  if (fn.name) {
    if (ts.isIdentifier(fn.name) || ts.isPrivateIdentifier(fn.name)) return fn.name.text;
    return fn.name.getText();
  }
  const p = fn.parent;
  if (!p) return '<anonymous>';
  if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
  if (ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p)) {
    const n = p.name;
    if (ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isNumericLiteral(n)) return n.text;
  }
  if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(p.left)) {
    return p.left.text;
  }
  return '<anonymous>';
}

/** 解析单文件：返回 sourceFile、行数组、扁平节点表（含祖先链）、函数表。 */
export function buildFileContext(file, relPath, code, ts) {
  let kind = ts.ScriptKind.TS;
  if (file.endsWith('.tsx')) kind = ts.ScriptKind.TSX;
  else if (file.endsWith('.jsx')) kind = ts.ScriptKind.JSX;
  else if (file.endsWith('.js') || file.endsWith('.mjs') || file.endsWith('.cjs')) kind = ts.ScriptKind.JS;
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, kind);
  const lines = code.split('\n');
  const nodes = [];
  const functions = [];

  const visit = (node, ancestors) => {
    nodes.push({ node, ancestors });
    if (isFunctionLike(node, ts)) {
      functions.push(node);
    }
    for (const child of node.getChildren(sf)) {
      // 跳过 JSDoc / token 等噪音，只保留有意义的节点
      visit(child, [...ancestors, node]);
    }
  };
  visit(sf, []);

  return { file, relPath, sf, code, lines, nodes, functions, ts };
}

/** 在子树中查找是否含某类节点（不穿越嵌套函数体）。 */
export function subtreeHas(node, ts, predicate, opts = {}) {
  const { skipFunctions = true } = opts;
  let found = false;
  const rec = (n, isRoot) => {
    if (found) return;
    if (!isRoot && skipFunctions && isFunctionLike(n, ts)) return;
    if (predicate(n)) {
      found = true;
      return;
    }
    for (const c of n.getChildren()) rec(c, false);
  };
  rec(node, true);
  return found;
}

/** 计算函数的规模 / 复杂度指标（只统计直属本函数的节点，不穿透嵌套函数）。 */
export function computeMetrics(fn, ts) {
  let cyclomatic = 1;
  let maxDepth = 0;
  let decisionPoints = 0;
  let awaitCount = 0;
  let awaitInLoop = 0;
  let loopDepth = 0;

  const bump = (n) => {
    cyclomatic += 1;
    decisionPoints += 1;
  };
  const isLoop = (n) =>
    n.kind === ts.SyntaxKind.ForStatement ||
    n.kind === ts.SyntaxKind.ForInStatement ||
    n.kind === ts.SyntaxKind.ForOfStatement ||
    n.kind === ts.SyntaxKind.WhileStatement ||
    n.kind === ts.SyntaxKind.DoStatement;

  const rec = (n, depth, isRoot) => {
    if (!isRoot && isFunctionLike(n, ts)) return;
    let childDepth = depth;
    const k = n.kind;

    if (
      k === ts.SyntaxKind.IfStatement ||
      isLoop(n) ||
      k === ts.SyntaxKind.SwitchStatement ||
      k === ts.SyntaxKind.CatchClause ||
      k === ts.SyntaxKind.ConditionalExpression
    ) {
      bump(n);
      childDepth = depth + 1;
      if (isLoop(n)) loopDepth += 1;
    } else if (k === ts.SyntaxKind.CaseClause) {
      bump(n);
    } else if (
      k === ts.SyntaxKind.AmpersandAmpersandToken ||
      k === ts.SyntaxKind.BarBarToken ||
      k === ts.SyntaxKind.QuestionQuestionToken
    ) {
      bump(n);
    } else if (k === ts.SyntaxKind.AwaitExpression) {
      awaitCount += 1;
      if (loopDepth > 0) awaitInLoop += 1;
    }

    if (childDepth > maxDepth) maxDepth = childDepth;

    for (const c of n.getChildren()) rec(c, childDepth, false);
    if (
      k === ts.SyntaxKind.IfStatement ||
      isLoop(n) ||
      k === ts.SyntaxKind.SwitchStatement ||
      k === ts.SyntaxKind.CatchClause ||
      k === ts.SyntaxKind.ConditionalExpression
    ) {
      if (isLoop(n)) loopDepth -= 1;
    }
  };
  rec(fn, 0, true);

  const sf = fn.getSourceFile();
  const start = sf.getLineAndCharacterOfPosition(fn.getStart(sf)).line + 1;
  const end = sf.getLineAndCharacterOfPosition(fn.end).line + 1;
  const params = fn.parameters ? fn.parameters.length : 0;

  return {
    startLine: start,
    endLine: end,
    lineCount: end - start + 1,
    paramCount: params,
    cyclomatic,
    decisionPoints,
    maxDepth,
    awaitCount,
    awaitInLoop,
  };
}

/** 行号工具。 */
export function lineOf(sf, node) {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}
