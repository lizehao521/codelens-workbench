#!/usr/bin/env node
/**
 * check-terminal-return-paths.mjs — ⑤ 终局收口的 AST 静态判据（NEW20）。
 *
 * 判据：`AgentLoopService.runLoop` / `finishWithFinalAnswer` 的每条 `return`
 * 之前必须先出现 `finish()` 或 `closeFailedRun()`（允许 `finishWithFinalAnswer()`
 * 这种已封装的终局 helper）；对 `executeToolRound` 的 `{terminated:true}` 与
 * `runTurn` 的 `{kind:'terminated'}` 同样要求，堵住「委派契约」口头化。
 *
 * 不跑上游、不执行 TS：只用 TypeScript Compiler API 解析源码。找不到方法 = UNEXEC。
 *
 * 用法：node scripts/check-terminal-return-paths.mjs [--json]
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(serverRoot, 'src', 'services', 'agent', 'agent-loop.service.ts');
const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const TERMINAL_CALLS = ['this.finish(', 'this.finishWithFinalAnswer(', 'this.closeFailedRun('];

function methodOf(name) {
  let found = null;
  const visit = (node) => {
    if (ts.isClassDeclaration(node) && node.name?.text === 'AgentLoopService') {
      for (const member of node.members) {
        if (ts.isMethodDeclaration(member) && member.name.getText(sf) === name) found = member;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/** 直接前驱语句里出现终局调用即视为已收口（不看嵌套函数，避免误报）。 */
function hasTerminalCallBefore(ret) {
  let node = ret;
  while (node.parent) {
    const parent = node.parent;
    if (ts.isBlock(parent)) {
      const idx = parent.statements.indexOf(node);
      for (let i = 0; i < idx; i += 1) {
        const text = parent.statements[i].getText(sf);
        if (TERMINAL_CALLS.some((call) => text.includes(call))) return true;
      }
    }
    if (ts.isIfStatement(parent) && contains(parent.thenStatement, ret)) {
      const cond = parent.expression.getText(sf);
      // 委派契约：runTurn/executeToolRound 已在本方法内 finish 的终止标记。
      if (/\.terminated\b|\bkind\s*===\s*['"]terminated['"]/.test(cond)) return true;
    }
    node = parent;
  }
  return false;
}

function contains(outer, target) {
  let node = target;
  while (node) {
    if (node === outer) return true;
    node = node.parent;
  }
  return false;
}

function returnsOf(method) {
  const out = [];
  const visit = (node) => {
    if (node !== method && (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node))) return;
    if (ts.isReturnStatement(node)) out.push(node);
    ts.forEachChild(node, visit);
  };
  visit(method);
  return out;
}

function objectHasString(prop, value) {
  if (!prop || !ts.isObjectLiteralExpression(prop)) return false;
  return prop.properties.some((p) => {
    if (!ts.isPropertyAssignment(p)) return false;
    const key = p.name.getText(sf);
    const init = p.initializer.getText(sf);
    return (key === 'terminated' && init === 'true') || (key === 'kind' && init === `'${value}'`);
  });
}

const checks = [
  { name: 'runLoop', returns: (m) => returnsOf(m).map((r) => ({ r, label: 'every return' })) },
  { name: 'finishWithFinalAnswer', returns: (m) => returnsOf(m).map((r) => ({ r, label: 'every return' })) },
  { name: 'executeToolRound', returns: (m) => returnsOf(m).filter((r) => objectHasString(r.expression, 'terminated')).map((r) => ({ r, label: 'terminated:true' })) },
  { name: 'runTurn', returns: (m) => returnsOf(m).filter((r) => objectHasString(r.expression, 'terminated')).map((r) => ({ r, label: 'kind:terminated' })) },
];

const violations = [];
const stats = {};
for (const check of checks) {
  const method = methodOf(check.name);
  if (!method) {
    console.error(`[terminal-return] UNEXEC：找不到方法 ${check.name}`);
    process.exit(2);
  }
  const items = check.returns(method);
  stats[check.name] = items.length;
  for (const { r, label } of items) {
    if (!hasTerminalCallBefore(r)) {
      const line = sf.getLineAndCharacterOfPosition(r.getStart(sf)).line + 1;
      violations.push({ method: check.name, label, line });
    }
  }
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ ok: violations.length === 0, stats, violations }, null, 2));
} else {
  console.log(`[terminal-return] ${violations.length === 0 ? 'OK' : 'FAIL'}：${JSON.stringify(stats)}`);
  for (const v of violations) console.error(`  ${v.method}:${v.line} ${v.label} 未经 finish()/closeFailedRun()`);
}
process.exit(violations.length === 0 ? 0 : 1);
