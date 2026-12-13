#!/usr/bin/env node
/**
 * 静态终局 return 判据（S-3）。
 *
 * 在 agent-loop.service.ts 中，finish / closeFailedRun 表示当前执行路径已经终局：
 * - 普通控制流必须在同一 block 的下一条语句 return/throw，防止终局后继续执行；
 * - finishCancelled 与 closeFailedRun 是专用收尾函数，终局调用必须是函数体最后一条语句。
 *
 * 使用 TypeScript AST 而不是正则，避免注释、字符串、嵌套代码块造成误判。
 * 退出码：0 全部通过 / 1 存在终局后继续执行 / 2 源文件不可读或无法解析。
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = fileURLToPath(new URL('..', import.meta.url)); // server/
const TARGET = join(ROOT, 'src', 'services', 'agent', 'agent-loop.service.ts');
const EXEMPT_TERMINAL_OWNERS = new Set(['finishCancelled', 'closeFailedRun']);

if (!existsSync(TARGET)) {
  console.error(`[UNEXEC] 终局判据源文件不可得：${TARGET}`);
  process.exit(2);
}

const sourceText = readFileSync(TARGET, 'utf8');
const source = ts.createSourceFile(TARGET, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
if (source.parseDiagnostics.length > 0) {
  for (const diagnostic of source.parseDiagnostics) {
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
    console.error(`[UNEXEC] TypeScript AST 解析失败：${message}`);
  }
  process.exit(2);
}

function isTerminalCall(node) {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false;
  const receiver = node.expression.expression;
  const name = node.expression.name.text;
  return receiver.kind === ts.SyntaxKind.ThisKeyword && (name === 'finish' || name === 'closeFailedRun');
}

function ownerName(node) {
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isMethodDeclaration(current) || ts.isFunctionDeclaration(current)) {
      return current.name?.getText(source) ?? '<anonymous>';
    }
    if (ts.isArrowFunction(current) || ts.isFunctionExpression(current)) {
      const parent = current.parent;
      if (ts.isVariableDeclaration(parent)) return parent.name.getText(source);
      if (ts.isPropertyAssignment(parent)) return parent.name.getText(source);
      return '<anonymous>';
    }
  }
  return '<module>';
}

const failures = [];
const calls = [];
function visit(node) {
  if (isTerminalCall(node)) {
    calls.push(node);
    const statement = node.parent;
    const owner = ownerName(node);
    if (!ts.isExpressionStatement(statement) || !ts.isBlock(statement.parent)) {
      failures.push(`第 ${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1} 行：终局调用必须是独立语句（owner=${owner}）`);
    } else {
      const statements = statement.parent.statements;
      const index = statements.indexOf(statement);
      const next = statements[index + 1];
      if (EXEMPT_TERMINAL_OWNERS.has(owner)) {
        if (index !== statements.length - 1) {
          failures.push(`第 ${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1} 行：收尾函数 ${owner} 的终局调用后仍有语句`);
        }
      } else if (!next || (!ts.isReturnStatement(next) && !ts.isThrowStatement(next))) {
        failures.push(`第 ${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1} 行：${owner} 的终局调用后必须立即 return/throw`);
      }
    }
  }
  ts.forEachChild(node, visit);
}
visit(source);

if (calls.length === 0) {
  console.error('[FAIL] 未发现任何 finish / closeFailedRun 调用，判据目标可能已漂移');
  process.exit(1);
}
if (failures.length > 0) {
  console.error(`[FAIL] 终局 return 判据：${failures.length} 处违规 / ${calls.length} 个终局调用`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`[PASS] 终局 return 判据：${calls.length} 个 finish / closeFailedRun 调用均有明确终局出口`);
