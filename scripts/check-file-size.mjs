#!/usr/bin/env node
/**
 * 单文件行数棘轮闸：存量按现状封顶只许缩，增量一律 ≤300 行。
 *
 * 用法：
 *   node scripts/check-file-size.mjs              # 扫 server/src + client/src + scripts/tests 并判定
 *   node scripts/check-file-size.mjs --self-test  # 用受跟踪夹具自证（不扫盘）
 *   node scripts/check-file-size.mjs --tighten --reason="<人工理由>"  # 把清单上限下调到实测值（人工改尺子）
 * 退出码：0 达标 / 1 有文件越线、清单有孤儿 或 --tighten 缺 --reason / 2 扫描为空、清单不可得或自证失败（UNEXEC）
 *
 * 行数口径：物理行（按 \n 切分，含空行与注释）。不算「有效代码行」——那需要语言解析，
 * 而把注释和空行排除掉会让「删注释压行数」变成合规手段，正好绕过这道闸想防的事。
 */

import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { DEFAULT_LIMIT, evaluate, tighten } from './lib/file-size-ratchet.mjs';
import { resolveGateRoot } from './lib/gate-root.mjs';

/**
 * 根解析（R124-C1 / 来源 R120-C2）：`--root=` > cwd（是仓库根时）> 脚本位置。
 * 不能纯按脚本位置算——验用时把夹具建在临时目录，闸会读到**真实**清单，
 * `--tighten` 于是改写了真实 `scripts/file-size-baseline.json`（实测 33 条 ceiling 被下调）。
 */
const {
  root: ROOT,
  source: ROOT_SOURCE,
  rejected: ROOT_REJECTED,
  warning: ROOT_WARNING,
} = resolveGateRoot(process.argv.slice(2), import.meta.url);
if (ROOT_WARNING) console.error(`[check-file-size] ${ROOT_WARNING}`);
if (ROOT_REJECTED) {
  console.error(`[UNEXEC] ${ROOT_REJECTED} —— 拒绝回落真实仓库（防止误改真实清单）`);
  process.exit(2);
}
const BASELINE = join(ROOT, 'scripts', 'file-size-baseline.json');
const AUDIT = join(ROOT, 'scripts', 'file-size-audit.jsonl');
const FIXTURE = join(ROOT, 'scripts', 'fixtures', 'file-size-ratchet', 'cases.json');
const SCAN_ROOTS = ['server/src', 'client/src', 'server/scripts', 'server/tests', 'client/tests', 'scripts'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'coverage', '.git']);

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * 扫盘：数 .ts/.tsx/.mjs/.cjs，排除 .d.ts（声明文件不是实现，行数无意义）。
 *
 * R9-RA-C8（W1）：原口径只收 .ts/.tsx 且根不含 `scripts/`，于是 `scripts/lib/mutations.mjs`（870 行）
 * 这类「闸自己的实现」根本不在计数对象里——豁免清单在它身上是空的（名实不符）。
 * 扩对象会一次翻出 8 件越线（见 baseline `_raisedReason`），逐件按当前行数封顶（只缩不涨）。
 */
function scan() {
  const out = [];
  const walk = (dir, rel) => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, e.name);
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(abs, r);
      } else if (/\.(ts|tsx|mjs|cjs)$/.test(e.name) && !e.name.endsWith('.d.ts')) {
        out.push({ file: r, lines: readFileSync(abs, 'utf8').split('\n').length });
      }
    }
  };
  for (const root of SCAN_ROOTS) walk(join(ROOT, root), root);
  return out.sort((a, b) => a.file.localeCompare(b.file));
}

/** 自证：用受跟踪夹具证明这道闸能红、能绿、空扫描记 UNEXEC、孤儿判红、上限只降不升。 */
function selfTest() {
  const fx = readJson(FIXTURE);
  if (!fx || !fx.cases || !fx.tighten) {
    console.error(`[ERR] 自证夹具不可得：${FIXTURE}`);
    process.exit(2);
  }
  const problems = [];
  const paths = (arr) => arr.map((x) => x.file).sort();

  for (const [name, c] of Object.entries(fx.cases)) {
    const r = evaluate(c.files, fx.entries, fx.limit ?? DEFAULT_LIMIT);
    const e = c.expect;
    if (r.unexec !== e.unexec) problems.push(`${name}: unexec=${r.unexec}，期望 ${e.unexec}`);
    if (r.passed !== e.passed) problems.push(`${name}: passed=${r.passed}，期望 ${e.passed}`);
    const got = paths(r.failures);
    const want = [...e.failures].sort();
    if (got.join('|') !== want.join('|')) problems.push(`${name}: 判红清单 [${got}]，期望 [${want}]`);
    if (e.stale && paths(r.stale).join('|') !== [...e.stale].sort().join('|')) {
      problems.push(`${name}: 孤儿清单不对`);
    }
    if (e.graduated && paths(r.graduated).join('|') !== [...e.graduated].sort().join('|')) {
      problems.push(`${name}: 可出清单不对`);
    }
  }

  const t = tighten(fx.entries, fx.tighten.files);
  for (const [file, ceiling] of Object.entries(fx.tighten.expectCeilings)) {
    const got = t.find((x) => x.file === file)?.ceiling;
    if (got !== ceiling) problems.push(`tighten: ${file} 上限=${got}，期望 ${ceiling}（只许下调）`);
  }

  if (problems.length > 0) {
    console.error('[FAIL] 行数棘轮闸自证未通过：');
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(2);
  }
  console.log('[PASS] 行数棘轮闸自证：能红、能绿、空扫描记 UNEXEC、孤儿判红、上限只降不升');
  process.exit(0);
}

if (process.argv.includes('--self-test')) selfTest();

const baseline = readJson(BASELINE);
if (!baseline || !Array.isArray(baseline.entries)) {
  console.error(`[UNEXEC] 棘轮清单不可得：${BASELINE}`);
  process.exit(2);
}
const limit = baseline.limit ?? DEFAULT_LIMIT;
const files = scan();
if (files.length === 0) {
  console.error(`[UNEXEC] 扫描到 0 个文件（根：${SCAN_ROOTS.join(', ')}）—— 什么都没量到，不算通过`);
  process.exit(2);
}

if (process.argv.includes('--tighten')) {
  const next = tighten(baseline.entries, files);
  const lowered = next.filter((e, i) => e.ceiling !== baseline.entries[i].ceiling);
  if (lowered.length === 0) {
    console.log('[PASS] 棘轮清单无需下调（所有存量都未低于自己的上限）');
    process.exit(0);
  }
  const reasonArg = process.argv.find((a) => a.startsWith('--reason='));
  const reason = (reasonArg ? reasonArg.slice('--reason='.length) : '').trim();
  if (!reason) {
    console.error(
      `  [拒绝] --tighten 必须带 --reason="<人工确认理由>"：改 ${BASELINE} 就是改尺子，` +
        '不允许静默落盘（口径同 scripts/reanchor-baseline.mjs）。',
    );
    console.error('  → node scripts/check-file-size.mjs --tighten --reason="<为何可以下调这些上限>"');
    process.exit(1);
  }
  for (const e of lowered) {
    const old = baseline.entries.find((x) => x.file === e.file).ceiling;
    console.log(`  下调 ${e.file}: ${old} → ${e.ceiling}`);
  }
  const before = baseline.entries.length;
  baseline.entries = next;
  baseline._tightenedAt = new Date().toISOString();
  const backupPath = `${BASELINE}.bak.${baseline._tightenedAt.replace(/[:.]/g, '-')}`;
  copyFileSync(BASELINE, backupPath);
  writeFileSync(BASELINE, `${JSON.stringify(baseline, null, 2)}\n`, 'utf8');
  const audit = {
    auditId: `tighten-${Date.now().toString(36)}`,
    at: new Date().toISOString(),
    reason,
    attribution: 'human',
    root: ROOT,
    rootSource: ROOT_SOURCE,
    cwd: process.cwd(),
    magnitude: { lowered: lowered.length, entriesBefore: before, entriesAfter: next.length },
    backupPath,
  };
  writeFileSync(AUDIT, `${JSON.stringify(audit)}\n`, { flag: 'a' });
  console.log(`[PASS] 已下调 ${lowered.length} 条上限（人工改尺子，attribution=human，需重锚基线）`);
  console.log(`  审计行：${AUDIT}｜写前备份：${backupPath}`);
  process.exit(0);
}
const { results, failures, stale, graduated, passed, scanned } = evaluate(files, baseline.entries, limit);
// R14：读数必须诚实——`0 越线` 的真实语义是「现存文件的行数没有一个比基线涨了」，
// **不是**「没有文件超过 300 行」（存量豁免 ${baseline.entries.length} 件本身就是超限的）。
// 存量超限清单单独立项（DR14-M-C3），本闸不假装"全部达标"。
const overStock = files.filter((f) => (f.lines ?? 0) > limit).length;
console.log(
  `行数棘轮：扫到 ${scanned} 个文件 / ${passed} 未超自身上限 / ${failures.length} 越线` +
    `（增量上限 ${limit} 行；存量豁免 ${baseline.entries.length} 件，其中 ${overStock} 个文件**当前实际超过 ${limit} 行**）`,
);
console.log(`  根：${ROOT}（来源：${ROOT_SOURCE}）`);
console.log(
  `  口径：本闸只保证「**行数不增长**」（存量按基线封顶只许缩），` +
    `**不表示**「没有文件超 ${limit} 行」；存量超限清单见台账 R14-M-C3（deferred）`,
);
for (const f of failures) console.log(`  FAIL  ${f.file} ${f.lines ?? '(不存在)'} 行 —— ${f.reason}`);
if (stale.length > 0) console.log(`  其中清单孤儿 ${stale.length} 件：删除/重命名后必须同步清单`);
for (const g of graduated) console.log(`  可出清单  ${g.file} 已缩到 ${g.lines} 行（≤${limit}），可从豁免里移除`);

if (failures.length > 0) {
  console.error(`[FAIL] ${failures.length} 处越线`);
  process.exit(1);
}
console.log('[PASS] 行数棘轮：无越线（= 行数不增长，非「无文件超限」）');
process.exit(0);