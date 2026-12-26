#!/usr/bin/env node
/**
 * 变更单表单闸 · 只读检查（R5-C1/C2/C3；R12-1 扩 F5/F6/F7）。
 * 为什么加：v4 五道硬闸里 A1/A2/A5 此前只有文字约束、无机器兜底（W3 实证 raw/W3-闸门实证.md §②）。
 * 断言（F4/F7 需要 git base，只在有「本次改动集」的场合跑；判定纯函数见 lib/change-forms-asserts.mjs）：
 *   F1 需求池 —— 「## 需求池（搁置）」段五列齐 + 非空（空表不算落地）
 *   F2 对账表 —— v4 §13 七列对账表（含自用状态），每行 7 列，≥1 张
 *   F3 三问   —— 变更单含 判据=/闸门=/账本=；范围按 --base 日志 diff 新增行，无 --base 退化 since 起点
 *   F4 判据先行 —— src 改动须同包出现测试，或在 judgment-exemptions.json 登记豁免（reason≥8 字 + review_by）
 *   F5 回滚点 —— 回滚点= 整值命中 tag/sha/commit:/snapshot: 四类之一；**含中文/非 ASCII 一律 FAIL**（结构式，理由写旁边字段）；范围由 since=<id> 声明
 *   F6 重构停止条件 —— 重构单须 目标度量=+停止条件= 且非占位词；范围同 F5
 *   F7 符号命中 —— 测试文本命中改动 src 导出符号；0 命中 WARN 不阻断（0 命中 ≠ PASS）
 * 退出码：0 全 PASS（SKIP/WARN 不影响退出码）；1 存在 FAIL。
 * 用法：node scripts/check-change-forms.mjs [--json] [--root=<dir>] [--base=origin/main]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PLACEHOLDERS,
  evaluateRefactor,
  rollbackReason,
  extractExportSymbols,
  extractTickets,
  hasThreeQuestions,
  parseSinceId,
  resolveScope,
  testHitsSymbol,
  ticketIdsFromAddedLines,
} from './lib/change-forms-asserts.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argRoot = process.argv.find((a) => a.startsWith('--root='));
const ROOT = argRoot ? path.resolve(argRoot.slice('--root='.length)) : path.resolve(HERE, '..');
const argBase = process.argv.find((a) => a.startsWith('--base='));
const BASE = argBase ? argBase.slice('--base='.length) : '';
const json = process.argv.includes('--json');
const results = [];
const add = (check, status, msg, detail = '') => results.push({ check, status, msg, detail });

const LOG = 'RSI-REVIEW-LOG-NEW.md';
const EXEMPT = 'docs/agent/judgment-exemptions.json';
const POOL_COLS = ['需求', '为什么搁置', '缺哪段回路', '登记轮次', '状态'];
const RECON_COLS = ['编号', '所属轮次', '类型', '来源', '处理', '自用状态', '验收状态'];
/** 表头归一：v4 §13 七列在实际书写时会带括号说明（「类型（修复·精炼…）」），比较时剥掉括号备注 */
const baseCol = (c) => String(c).replace(/[（(][^）)]*[）)]/g, '').trim();

const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
if (!existsSync(path.join(ROOT, LOG))) {
  add('F1', 'FAIL', `日志不存在：${LOG}`);
  report();
}
const lines = read(LOG).split('\n');
const allTickets = extractTickets(lines);
const SINCE = parseSinceId(lines.join('\n'));

const tableAfter = (headingRe) => {
  const at = lines.findIndex((l) => headingRe.test(l));
  if (at < 0) return null;
  for (let i = at + 1; i < lines.length; i += 1) {
    if (/^##\s/.test(lines[i])) return null; // 段内没表
    if (/^\|/.test(lines[i])) {
      const head = lines[i].split('|').slice(1, -1).map((c) => c.trim());
      const rows = [];
      for (let j = i + 2; j < lines.length; j += 1) {
        if (!/^\|/.test(lines[j])) break;
        rows.push({ line: j + 1, cells: lines[j].split('|').slice(1, -1).map((c) => c.trim()) });
      }
      return { headLine: i + 1, head, rows };
    }
  }
  return null;
};

// ── F1：需求池（搁置） ─────────────────────────────────────
const pool = tableAfter(/^##\s*需求池（搁置）/);
if (!pool) {
  add('F1', 'FAIL', '日志缺「## 需求池（搁置）」段（v4 §3：写不出自用回路的需求必须登记为什么搁置 / 缺哪段回路）');
} else {
  const miss = POOL_COLS.filter((c) => !pool.head.includes(c));
  add('F1', miss.length ? 'FAIL' : 'PASS', miss.length ? `需求池表头缺列：${miss.join(', ')}` : `需求池表头五列齐（${POOL_COLS.join(' / ')}）`, `:${pool.headLine}`);
  add('F1', pool.rows.length ? 'PASS' : 'FAIL', pool.rows.length ? `需求池 ${pool.rows.length} 条（非空表）` : '需求池表为空（空表 = 没落地，不算通过）');
  const badRows = pool.rows.filter((r) => r.cells.length !== POOL_COLS.length);
  if (badRows.length) add('F1', 'FAIL', `${badRows.length} 条需求池行不是 ${POOL_COLS.length} 列`, badRows.map((r) => `:${r.line}`).join(' '));
}

// ── F2：对账表 7 列 ───────────────────────────────────────
const recon = [];
for (let i = 0; i < lines.length; i += 1) {
  if (!/^\|\s*编号\s*\|/.test(lines[i])) continue;
  const head = lines[i].split('|').slice(1, -1).map((c) => c.trim());
  if (head.map(baseCol).join('|') !== RECON_COLS.join('|')) continue;
  const rows = [];
  for (let j = i + 2; j < lines.length; j += 1) {
    if (!/^\|/.test(lines[j])) break;
    rows.push({ line: j + 1, cells: lines[j].split('|').slice(1, -1).map((c) => c.trim()) });
  }
  recon.push({ headLine: i + 1, head, rows });
}
add('F2', recon.length ? 'PASS' : 'FAIL', recon.length ? `七列对账表 ${recon.length} 张（含「自用状态」）` : '日志里没有 v4 §13 七列对账表（含「自用状态」列）');
const emptyRecon = recon.filter((t) => t.rows.length === 0);
if (emptyRecon.length) add('F2', 'FAIL', `${emptyRecon.length} 张七列对账表只有表头没有数据行（空表不算落地）`, emptyRecon.map((t) => `:${t.headLine}`).join(' '));
const badRecon = recon.flatMap((t) => t.rows.filter((r) => r.cells.length !== RECON_COLS.length).map((r) => ({ r, t })));
if (badRecon.length) {
  add('F2', 'FAIL', `${badRecon.length} 行对账表不是 7 列`, badRecon.slice(0, 10).map((x) => `:${x.r.line}`).join(' '));
}

// ── F3：变更单三问（范围：--base 日志 diff 新增行；无 --base 退化 since 口径） ──
// 历史声明块 <!-- change-forms: floor=N --> 保留在日志里，但**不再驱动 F3**。
// 理由：日志存在两套轮号（治理轮 R30–R53 与文档面轮 R10–R12），按数字轮号比较会
// 误伤历史 62 张单（check-value V2 同款事故）；F3 范围改由 base diff 新增行 / since 起点划定。
{
  let scopeTickets = [];
  let scopeLabel = '';
  if (BASE) {
    // 按日志 diff 的**新增行**提取单据（`git diff --name-only` 只能拿到文件，拿不到新增行里的单据）
    let diffOut = '';
    try {
      diffOut = execFileSync('git', ['diff', `${BASE}...HEAD`, '--', LOG], { cwd: ROOT, encoding: 'utf8' });
    } catch (err) {
      add('F3', 'FAIL', `git diff ${BASE}...HEAD -- ${LOG} 失败：${err.message.split('\n')[0]}`);
    }
    const addedIds = ticketIdsFromAddedLines(diffOut);
    scopeTickets = allTickets.filter((t) => addedIds.has(t.id));
    scopeLabel = `base=${BASE} 新增行`;
  } else {
    const scope = resolveScope(allTickets, SINCE);
    if (!scope.declared) add('F3', 'SKIP', '日志未声明 since= 且未给 --base，三问闸无法界定适用单（floor 声明不再驱动 F3）');
    else if (scope.at < 0) add('F3', 'SKIP', `since=${SINCE} 在日志里找不到对应变更单行（0 张在范围），三问闸未生效`);
    else { scopeTickets = scope.list; scopeLabel = `since=${SINCE} 起`; }
  }
  if (!results.some((r) => r.check === 'F3')) {
    if (!scopeTickets.length) {
      // 反假绿：扫到 0 张就说 0 张，**不冒充 PASS**（否则闸没生效也显示通过，是历史事故同款）
      add('F3', 'SKIP', `${scopeLabel || '范围'} 尚无变更单（0 张），三问闸未生效 —— 下一张单落单即生效`);
    } else {
      const missing = scopeTickets.filter((t) => !hasThreeQuestions(t));
      add(
        'F3',
        missing.length ? 'FAIL' : 'PASS',
        missing.length
          ? `${missing.length} 张变更单（${scopeLabel} 共 ${scopeTickets.length} 张）缺「判据= / 闸门= / 账本=」三问`
          : `${scopeLabel} 的 ${scopeTickets.length} 张变更单三问齐备（A5：缺闸补三问）`,
        missing.slice(0, 10).map((t) => `${t.raw || t.id}(:${t.i})`).join(' '),
      );
    }
  }
}

// ── F5/F6：变更单按 since 范围切片（判定纯函数在 lib/change-forms-asserts.mjs） ──
// 日志存在两套轮号，数字比较会把 62 张历史单误判成新增单（见 check-value V2 事故记录），
// 故 F5/F6 一律按变更单 id 画范围，不按数字轮号比较。

// ── F5：回滚点（按 since 声明划定范围） ──────────────────────
{
  const scope = resolveScope(allTickets, SINCE);
  if (!scope.declared) {
    add('F5', 'SKIP', '日志未声明 <!-- change-forms: since=<变更单 id> -->，回滚点闸不启用（无法界定适用单）');
  } else if (scope.at < 0) {
    // 反假绿：声明的起点单不在日志里，0 张就说 0 张，不冒充 PASS
    add('F5', 'SKIP', `since=${SINCE} 在日志里找不到对应变更单行（0 张在范围），回滚点闸未生效 —— 下一张单落单即生效`);
  } else if (!scope.list.length) {
    add('F5', 'SKIP', `since=${SINCE} 起尚无变更单（0 张），回滚点闸未生效`);
  } else {
    const exists = (rel) => existsSync(path.join(ROOT, rel));
    const bad = scope.list.filter((t) => rollbackReason(t.l, exists) !== '');
    add(
      'F5',
      bad.length ? 'FAIL' : 'PASS',
      bad.length
        ? `${bad.length} 张变更单（since=${SINCE} 起共 ${scope.list.length} 张）缺合规回滚点（值只允许 ASCII 的 tag/sha/commit:/snapshot:；含中文/非 ASCII 一律 FAIL）`
        : `since=${SINCE} 起的 ${scope.list.length} 张变更单回滚点合规（纯 ASCII 的 tag / sha / commit: / snapshot: 四类之一）`,
      bad.slice(0, 10).map((t) => `:${t.i} ${rollbackReason(t.l, exists)}`).join(' ; '),
    );
  }
}

// ── F6：重构单目标度量 + 停止条件（按 since 声明划定范围） ────
{
  const scope = resolveScope(allTickets, SINCE);
  if (!scope.declared) {
    add('F6', 'SKIP', '日志未声明 <!-- change-forms: since=<变更单 id> -->，重构停止条件闸不启用（无法界定适用单）');
  } else if (scope.at < 0) {
    add('F6', 'SKIP', `since=${SINCE} 在日志里找不到对应变更单行（0 张在范围），重构停止条件闸未生效 —— 下一张单落单即生效`);
  } else {
    const { refactors, bad } = evaluateRefactor(scope.list);
    if (!refactors.length) {
      add('F6', 'SKIP', `since=${SINCE} 起的 ${scope.list.length} 张变更单中无类型=重构 的单，停止条件闸未生效`);
    } else {
      add(
        'F6',
        bad.length ? 'FAIL' : 'PASS',
        bad.length
          ? `${bad.length} 张重构单（since=${SINCE} 起共 ${refactors.length} 张）缺齐套「目标度量= / 停止条件=」，或命中占位词（${PLACEHOLDERS.join(' / ')}）`
          : `since=${SINCE} 起的 ${refactors.length} 张重构单目标度量 + 停止条件齐套且非占位`,
        bad.slice(0, 10).map((t) => `:${t.i}`).join(' '),
      );
    }
  }
}

// ── F4：判据先行（配对检查，需 base） ───────────────────────
const isTest = (p) => /(^|\/)tests?\//.test(p) || /\.test\.[cm]?[jt]sx?$/.test(p) || /__tests__\//.test(p);
const isSrc = (p) => /^(server|client)\/src\//.test(p);
const pkgOf = (p) => (/^(server|client)\//.exec(p) ?? [])[1] ?? '';
let changed = [];
let srcChanged = [];
let testChanged = [];
if (!BASE) {
  add('F4', 'SKIP', '未给 --base，跳过判据先行配对（该断言只在有「本次改动集」的 PR 上成立）');
} else {
  try {
    changed = execFileSync('git', ['diff', '--name-only', `${BASE}...HEAD`], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean);
  } catch (err) {
    add('F4', 'FAIL', `git diff ${BASE}...HEAD 失败：${err.message.split('\n')[0]}`);
  }
  srcChanged = changed.filter((p) => isSrc(p) && !isTest(p));
  testChanged = changed.filter(isTest);
  let exempt = [];
  if (existsSync(path.join(ROOT, EXEMPT))) {
    try {
      const parsed = JSON.parse(read(EXEMPT));
      exempt = Array.isArray(parsed.exemptions) ? parsed.exemptions : [];
      const bad = exempt.filter(
        (e) => !e.path || !e.reason || String(e.reason).trim().length < 8 || !/^\d{4}-\d{2}-\d{2}$/.test(String(e.review_by ?? '')),
      );
      if (bad.length) {
        add('F4', 'FAIL', `${bad.length} 条豁免不合规：需要 path + reason（≥8 字）+ review_by（YYYY-MM-DD）`, bad.map((e) => String(e.path)).join(' | '));
      }
    } catch (err) {
      add('F4', 'FAIL', `豁免登记文件无法解析：${EXEMPT}（${err.message}）`);
    }
  }
  const exemptPaths = new Set(exempt.map((e) => String(e.path)));
  // 配对按包判定：改了 server/src 就必须有 server 侧测试，不能用 client/tests 的空壳顶包
  const uncovered = srcChanged.filter((p) => {
    if (exemptPaths.has(p)) return false;
    const pkg = pkgOf(p);
    return !testChanged.some((t) => pkgOf(t) === pkg);
  });
  if (uncovered.length) {
    add('F4', 'FAIL', `判据先行（A2）：${uncovered.length} 个 src 改动在本包内没有同批测试变更，也未登记豁免`, uncovered.slice(0, 10).join(' | '));
  } else if (srcChanged.length) {
    add('F4', 'PASS', `判据先行：${srcChanged.length} 个 src 改动 ↔ ${testChanged.length} 个测试改动（同包覆盖或豁免 ${srcChanged.length}/${srcChanged.length}）`);
  } else {
    add('F4', 'PASS', '本次无 src 改动（纯文档/脚本/CI），判据先行不适用但已记录（0 src）');
  }
}

// ── F7：符号命中（并入 F4 的 --base 通道；0 命中只 WARN，不阻断） ──
const testFiles = testChanged.filter((p) => /\.test\.[cm]?[jt]sx?$/.test(p));
if (!BASE) {
  add('F7', 'SKIP', '未给 --base，跳过符号命中检查（与 F4 同一改动集通道）');
} else if (!srcChanged.length) {
  add('F7', 'SKIP', '本次无 src 改动，符号命中不适用（0 src）');
} else if (!testFiles.length) {
  // 反假绿：本次没有 *.test.ts(x) 可扫，如实写 0 文件，不冒充 PASS
  add('F7', 'SKIP', `本次改动集里 0 个 *.test.ts(x)（扫到 ${testChanged.length} 个测试路径），符号命中未扫到文件（0 文件 ≠ PASS）`);
} else {
  const srcSymbols = new Set();
  for (const p of srcChanged) {
    const fp = path.join(ROOT, p);
    if (!existsSync(fp)) continue;
    for (const s of extractExportSymbols(readFileSync(fp, 'utf8'))) srcSymbols.add(s);
  }
  let hitFiles = 0;
  for (const p of testFiles) {
    const fp = path.join(ROOT, p);
    if (!existsSync(fp)) continue;
    if (testHitsSymbol(readFileSync(fp, 'utf8'), srcSymbols)) hitFiles += 1;
  }
  if (!srcSymbols.size) {
    add('F7', 'WARN', `符号命中：改动 src 未解析到导出符号（0 个可命中符号），扫 ${testFiles.length} 个测试文件，命中 ${hitFiles} —— 0 命中 ≠ PASS，测试可能挂名未触代码`, `src=${srcChanged.slice(0, 5).join(' | ')}`);
  } else if (hitFiles === 0) {
    add('F7', 'WARN', `符号命中：扫 ${testFiles.length} 个测试文件，命中 ${hitFiles}（改动符号 ${[...srcSymbols].slice(0, 5).join(', ')}）—— 0 命中 ≠ PASS：测试可能挂名未触代码，首跑红证据须进报告`, `test=${testFiles.slice(0, 5).join(' | ')}`);
  } else {
    add('F7', 'PASS', `符号命中：${hitFiles}/${testFiles.length} 个测试文件命中改动符号（import 名或调用名）`);
  }
}

report();

function report() {
  const fails = results.filter((r) => r.status === 'FAIL');
  if (json) {
    console.log(JSON.stringify({ ok: fails.length === 0, checks: results }, null, 2));
  } else {
    for (const r of results) {
      console.log(`[${r.status}] ${r.check} ${r.msg}`);
      if (r.detail && r.status !== 'PASS') console.log(`        ${r.detail}`);
    }
    console.log(`\n${fails.length === 0 ? 'PASS' : 'FAIL'}：${results.filter((r) => r.status !== 'FAIL').length}/${results.length} 项通过`);
  }
  process.exit(fails.length === 0 ? 0 : 1);
}
