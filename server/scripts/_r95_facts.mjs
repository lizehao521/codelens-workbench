#!/usr/bin/env node
/**
 * 轮 95 事实面（一）：backlog 事实核查 + 开工基线。
 *
 * 目的（择优前的「影响面 × 风险 × 依赖」要有读数，不能靠印象）：
 *   1. 工作区脏文件到底有多少、哪些是「非白名单」
 *      —— R83-C5 的事实面（连续多轮挂在 backlog，但没人量过它有多大）。
 *   2. 行数棘轮当前读数（文件数 / 豁免条数 / 越线）—— 本轮改判据时的尺子读数。
 *   3. 棘轮清单「合法删条」的两个真实形态有多少条（`可出清单` 与 `清单孤儿`），
 *      这是「要不要给删条开口子」的事实依据。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const out = {};

// ---- 1. 工作区脏文件面（R83-C5 事实）----
const status = git(['status', '--porcelain']).split('\n').filter(Boolean);
const buckets = { modified: [], untracked: [], other: [] };
for (const line of status) {
  const code = line.slice(0, 2);
  const path = line.slice(3).trim().replace(/^"|"$/g, '');
  if (code === '??') buckets.untracked.push(path);
  else if (code.includes('M')) buckets.modified.push(path);
  else buckets.other.push(line);
}
const WHITELIST = [
  'server/src/', 'server/tests/', 'server/scripts/', 'server/package.json', 'scripts/',
  'docs/', 'README.md', 'client/src/', 'client/package.json', 'package.json',
  'tsconfig.json', 'tsconfig.server.json', '.gitignore', 'codelens-evolution-workbench/',
];
const inWhitelist = (p) => WHITELIST.some((w) => p === w || p.startsWith(w));
const dirtyAll = [...buckets.modified, ...buckets.untracked];
out.dirty = {
  modifiedCount: buckets.modified.length,
  untrackedCount: buckets.untracked.length,
  otherCount: buckets.other.length,
  nonWhitelistCount: dirtyAll.filter((p) => !inWhitelist(p)).length,
  nonWhitelistSample: dirtyAll.filter((p) => !inWhitelist(p)).slice(0, 25),
  /** 已 tracked 但被改（`git commit -a` / `add -p` 会误带的那一类）。 */
  modifiedNonWhitelist: buckets.modified.filter((p) => !inWhitelist(p)),
};

// ---- 2. 行数棘轮读数 ----
const baseline = JSON.parse(readFileSync(join(ROOT, 'scripts/file-size-baseline.json'), 'utf8'));
const entries = baseline.entries ?? [];
out.ratchet = {
  limit: baseline.limit,
  entryCount: entries.length,
  entriesWithReason: entries.filter((e) => e._raisedReason).length,
  sampleEntry: entries[0] ?? null,
};

// ---- 3. 删条的两种「合法形态」有多少条 ----
const SCAN_ROOTS = ['server/src', 'client/src', 'server/scripts', 'server/tests', 'client/tests', 'scripts'];
const SKIP = new Set(['node_modules', 'dist', 'coverage', '.git']);
const scan = [];
const walk = (dir, rel) => {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, e.name);
    const r = `${rel}/${e.name}`;
    if (e.isDirectory()) {
      if (!SKIP.has(e.name)) walk(abs, r);
    } else if (/\.(ts|tsx|mjs|cjs)$/.test(e.name) && !e.name.endsWith('.d.ts')) {
      scan.push({ file: r, lines: readFileSync(abs, 'utf8').split('\n').length });
    }
  }
};
for (const root of SCAN_ROOTS) walk(join(ROOT, root), root);

const linesOf = new Map(scan.map((f) => [f.file, f.lines]));
const ceilingOf = new Map(entries.map((e) => [e.file, e.ceiling]));
const graduated = entries.filter((e) => linesOf.has(e.file) && linesOf.get(e.file) <= baseline.limit);
const stale = entries.filter((e) => !linesOf.has(e.file));
const over = scan.filter((f) => {
  const c = ceilingOf.get(f.file);
  return c === undefined ? f.lines > baseline.limit : f.lines > c;
});
out.shrinkLegit = {
  scanned: scan.length,
  /** 「缩到 ≤limit 可从豁免移除」的合法删条 —— 闸只打印、不拦。 */
  graduatedCount: graduated.length,
  graduatedSample: graduated.slice(0, 8),
  /** 「磁盘上没有」的合法删条（文件被删/改名后同步清单）。 */
  staleCount: stale.length,
  staleSample: stale.slice(0, 8),
  /** 当前越线文件数（闸的判红面）。 */
  overCount: over.length,
};

console.log(JSON.stringify(out, null, 2));
