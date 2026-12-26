#!/usr/bin/env node
/**
 * 服务层写点登记闸（W3 · R9-RB-C1/C2/C3）· 只读检查。
 *
 * 为什么加这条闸：
 *   `WRITE_INTENTS` 是按**工具 wireName** 建的键（`server/src/services/tools/write-intent.ts`），
 *   而服务层（`services/**`）的持久化写点**没有 wireName** —— 它不进工具注册表，也就永远不进写意图表。
 *   R9 实测：`services/**` 里有 **13 个文件 / 39 处**真实落盘写 API，分布在 RSI 运行态、MCP 配置、
 *   eval 提案、知识库、合并回写等处；候选 B-3 原本想把它们"压成 4 文件改动"，等于把 9 个内部写点
 *   留在写范围之外。本闸不改变运行时判定（**jail 先于 scope 的顺序契约不动**），只做两件事：
 *     1) 静态**登记**：每个服务层写点必须在 `docs/agent/service-write-points.json` 有一行；
 *     2) 静态**分级**：`guard=jail` 的写点必须指向 jail/writeScopeFor；`guard=internal` 的写点
 *        必须给审计（有审计行 → `audit=line`；没有 → `audit=gap` + gap_reason + expiry）。
 *
 * 五项断言：
 *   S1 集合双向一致 —— 扫描到的文件集合 == 登记表文件集合（多一个 = 未登记写点；少一个 = 登记过期）
 *   S2 字段合规     —— guard ∈ {jail,internal}；target/constraint 非空且 constraint 指得到来源（含 `:`）；
 *                       accepted=true 的 gap 行必须给 reason（≥8 字）；symbol 为字符串或 null
 *   S3 内部写点可交代 —— audit ∈ {line,gap}；gap 必须带 gap_reason（≥8 字）+ expiry（YYYY-MM-DD）
 *   S4 反假绿       —— 扫到 0 个文件即 FAIL；jail 行必须出现 jail/writeScopeFor 字样（不许写"内部实现"糊过去）
 *   S5 审计调用回源 —— audit=line 的 internal 行必须在源文件里 grep 到 `appendServiceAudit(` / `writeAuditLog(` 审计调用；
 *                       登记了 symbol 的还必须落在该 symbol 体内。只在 JSON 写"已接线"而源文件无调用 = FAIL。
 *
 * 退出码：0 = 全 PASS；1 = 存在 FAIL；2 = 登记表不可得。
 * 用法：node scripts/check-service-writes.mjs [--json]
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { rootFromHere } from './lib/gate-root.mjs';

const ROOT = rootFromHere(import.meta.url);
const REGISTRY = 'docs/agent/service-write-points.json';
const SCOPES = ['server/src/services'];
const PERSIST = /\b(writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream|rmSync|renameSync|mkdirSync|copyFileSync)\(/g;
const json = process.argv.includes('--json');

const results = [];
const add = (check, status, msg, detail = '') => results.push({ check, status, msg, detail });

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, e.name);
    if (e.isDirectory()) walk(abs, out);
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts')) out.push(abs);
  }
  return out;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 校验审计调用是否落在登记的 symbol 体内。
 * symbol 形如 `appendKnowledgeBaseItem` / `McpConfigStore.save` / `RsiBridgeService._compare`；
 * 取最后一段作为函数/方法名，定位声明后按花括号配对截出函数体，在体内 grep 审计调用
 * （`appendServiceAudit(` 服务层写点 / `writeAuditLog(` 重锚审计，二者任一即算回源）。
 */
const AUDIT_CALLS = ['appendServiceAudit(', ['writeAudit', 'Log('].join('')];
function hasAuditCall(text) {
  return AUDIT_CALLS.some((c) => text.includes(c));
}
function auditCallInSymbol(text, symbol) {
  if (!symbol) return { ok: hasAuditCall(text), reason: '' };
  const bare = symbol.split('.').pop();
  const declRe = new RegExp(
    `(?:function\\s+${escapeRe(bare)}\\b|(?:private|public)\\s+(?:async\\s+)?${escapeRe(bare)}\\b|(?:async\\s+)?${escapeRe(bare)}(?=\\s*\\())`
  );
  const m = declRe.exec(text);
  if (!m) return { ok: false, reason: `symbol \`${symbol}\` 在源文件未定位到声明` };
  // 先跳过参数列表（括号配对），再定位函数体花括号——类型注解里的 `{}` 不能算函数体边界。
  const parenStart = text.indexOf('(', m.index);
  if (parenStart < 0) return { ok: false, reason: `symbol \`${symbol}\` 参数列表无 \`(\`` };
  let depth = 0;
  let pi = parenStart;
  for (; pi < text.length; pi++) {
    if (text[pi] === '(') depth++;
    else if (text[pi] === ')') { depth--; if (depth === 0) break; }
  }
  // 跳过返回类型注解：签名尾 `): { 类型 } {` 的第一个 `{` 是类型对象，不是函数体。
  const matchBrace = (from) => {
    let d = 0;
    for (let k = from; k < text.length; k++) {
      if (text[k] === '{') d++;
      else if (text[k] === '}') { d--; if (d === 0) return k; }
    }
    return -1;
  };
  let braceStart = text.indexOf('{', pi);
  if (braceStart < 0) return { ok: false, reason: `symbol \`${symbol}\` 体无 \`{\` 边界` };
  const typeClose = matchBrace(braceStart);
  if (typeClose >= 0) {
    let q = typeClose + 1;
    while (q < text.length && /\s/.test(text[q])) q++;
    if (text[q] === '{') braceStart = q;
  }
  const bodyEnd = matchBrace(braceStart);
  if (bodyEnd < 0) return { ok: false, reason: `symbol \`${symbol}\` 函数体花括号不配对` };
  const body = text.slice(braceStart, bodyEnd + 1);
  return hasAuditCall(body)
    ? { ok: true, reason: '' }
    : { ok: false, reason: `审计调用不在 symbol \`${symbol}\` 体内` };
}

// ── 扫描 ──────────────────────────────────────────────────
const sites = new Map();
for (const scope of SCOPES) {
  const base = join(ROOT, scope);
  if (!existsSync(base)) continue;
  for (const abs of walk(base)) {
    const rel = abs.slice(ROOT.length + 1).split('\\').join('/');
    const n = (readFileSync(abs, 'utf8').match(PERSIST) ?? []).length;
    if (n > 0) sites.set(rel, n);
  }
}
const totalSites = [...sites.values()].reduce((a, b) => a + b, 0);

add(
  'S4',
  sites.size > 0 ? 'PASS' : 'FAIL',
  sites.size > 0
    ? `扫到 ${sites.size} 个文件 / ${totalSites} 处持久化写 API（scopes: ${SCOPES.join(', ')}）`
    : `扫到 0 个文件 —— 反假绿：什么都没量到不算通过（scopes: ${SCOPES.join(', ')}）`,
);

// ── 登记表 ────────────────────────────────────────────────
const regPath = join(ROOT, REGISTRY);
if (!existsSync(regPath)) {
  add('S1', 'FAIL', `登记表缺失：${REGISTRY}`);
  report();
}
const reg = JSON.parse(readFileSync(regPath, 'utf8'));
const entries = reg.entries ?? [];
const byFile = new Map(entries.map((e) => [String(e.file), e]));

// S1 双向一致
const unregistered = [...sites.keys()].filter((f) => !byFile.has(f));
const stale = entries.filter((e) => !sites.has(String(e.file)));
add(
  'S1',
  unregistered.length || stale.length ? 'FAIL' : 'PASS',
  unregistered.length || stale.length
    ? `${unregistered.length} 个未登记写点 + ${stale.length} 行登记过期（扫描 ${sites.size} / 登记 ${entries.length}）`
    : `写点集合双向一致：扫描 ${sites.size} 个文件 == 登记 ${entries.length} 行`,
  [...unregistered.slice(0, 8).map((f) => `未登记 ${f}`), ...stale.slice(0, 8).map((e) => `过期 ${e.file}`)].join(' | '),
);

// S2 字段合规 + S4 jail 语义
const badField = [];
for (const e of entries) {
  const guard = String(e.guard ?? '');
  if (!['jail', 'internal'].includes(guard)) badField.push(`${e.file} guard=${guard || '缺失'}（应 jail/internal）`);
  for (const f of ['target', 'constraint']) {
    if (typeof e[f] !== 'string' || !e[f].trim()) badField.push(`${e.file} ${f} 为空`);
  }
  if (typeof e.constraint === 'string' && !e.constraint.includes(':')) {
    badField.push(`${e.file} constraint 未指向来源（缺 file:line）`);
  }
  if (guard === 'jail' && !/jail|writeScopeFor/i.test(String(e.constraint))) {
    badField.push(`${e.file} guard=jail 但 constraint 未提 jail/writeScopeFor（不许写"内部实现"糊过去）`);
  }
  if ('symbol' in e && e.symbol !== null && typeof e.symbol !== 'string') {
    badField.push(`${e.file} symbol 必须为字符串或 null`);
  }
  if (e.accepted === true) {
    if (typeof e.reason !== 'string' || e.reason.trim().length < 8) {
      badField.push(`${e.file} accepted=true 但 reason 为空或过短（量化到期判据）`);
    }
  }
}
add('S2', badField.length ? 'FAIL' : 'PASS', badField.length ? `${badField.length} 处字段不合规` : `${entries.length} 行 guard/target/constraint 全部合规`, badField.slice(0, 8).join(' | '));

// S3 内部写点可交代
const badAudit = [];
for (const e of entries.filter((x) => x.guard === 'internal')) {
  if (!['line', 'gap'].includes(String(e.audit ?? ''))) {
    badAudit.push(`${e.file} audit=${e.audit ?? '缺失'}`);
    continue;
  }
  if (e.audit === 'gap') {
    if (typeof e.gap_reason !== 'string' || e.gap_reason.trim().length < 8) badAudit.push(`${e.file} gap 缺少 gap_reason`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(e.expiry ?? ''))) badAudit.push(`${e.file} gap 无到期日`);
  }
  if (e.audit === 'line' && typeof e.audit_at !== 'string') badAudit.push(`${e.file} audit=line 但未写 audit_at`);
}
const internal = entries.filter((e) => e.guard === 'internal').length;
const jail = entries.filter((e) => e.guard === 'jail').length;
add(
  'S3',
  badAudit.length ? 'FAIL' : 'PASS',
  badAudit.length
    ? `${badAudit.length} 处内部写点不可交代`
    : `内部写点 ${internal} 个：有审计行 ${entries.filter((e) => e.audit === 'line').length} / 明示 gap ${entries.filter((e) => e.audit === 'gap').length}（jail 写点 ${jail} 个）`,
  badAudit.slice(0, 8).join(' | '),
);

// S5 审计调用回源（反假绿：登记表写"已接线"必须在源文件 grep 到真实审计调用）
const badAuditSource = [];
for (const e of entries.filter((x) => x.guard === 'internal' && x.audit === 'line')) {
  const abs = join(ROOT, String(e.file));
  if (!existsSync(abs)) {
    badAuditSource.push(`${e.file} 源文件不存在`);
    continue;
  }
  const text = readFileSync(abs, 'utf8');
  if (!hasAuditCall(text)) {
    badAuditSource.push(`${e.file} 源文件 grep 不到审计调用（${AUDIT_CALLS.join(' / ')}）`);
    continue;
  }
  const res = auditCallInSymbol(text, e.symbol ? String(e.symbol) : null);
  if (!res.ok) badAuditSource.push(`${e.file} ${res.reason}`);
}
add(
  'S5',
  badAuditSource.length ? 'FAIL' : 'PASS',
  badAuditSource.length
    ? `${badAuditSource.length} 行审计行未在源文件回源到审计调用`
    : `audit=line 行 ${entries.filter((e) => e.audit === 'line').length} 条：源文件均回源到审计调用${entries.filter((e) => e.symbol).length ? '（symbol 体内定位）' : ''}`,
  badAuditSource.slice(0, 8).join(' | '),
);

report();

function report() {
  const fails = results.filter((r) => r.status === 'FAIL');
  if (json) {
    console.log(
      JSON.stringify(
        { ok: fails.length === 0, checks: results, files: sites.size, sites: totalSites, jail, internal },
        null,
        2,
      ),
    );
  } else {
    for (const r of results) {
      console.log(`[${r.status}] ${r.check} ${r.msg}`);
      if (r.detail && r.status !== 'PASS') console.log(`        ${r.detail}`);
    }
    console.log(`\n${fails.length === 0 ? 'PASS' : 'FAIL'}：${results.length - fails.length}/${results.length} 项通过`);
  }
  process.exit(fails.length === 0 ? 0 : 1);
}
