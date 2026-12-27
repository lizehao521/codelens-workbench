#!/usr/bin/env node
/**
 * 轮 95 事实面（二）：backlog 逐条现状核查（择优要有事实，不靠轮次记录转述）。
 *
 * 核查项：
 *   A. R94-C1 的「尺子不许改小」判据会不会误杀**合法删条**（缩到 ≤limit / 文件被删）。
 *      —— 实测：把一条「已缩到 ≤limit」的豁免删掉，R94 判据会不会红。
 *   B. R83-C5 里被点名的 4 类脏文件，当前是否仍在工作区。
 *   C. R87-C3：`node <相对路径>` 被 managed loader 拦是否仍成立（本轮已实测）。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const out = {};

// ---- A. 合法删条会不会被 R94 判据误杀 ----
const baseline = JSON.parse(readFileSync(join(ROOT, 'scripts/file-size-baseline.json'), 'utf8'));
const entries = baseline.entries ?? [];
const LIMIT = baseline.limit ?? 300;

const linesOf = (rel) => {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) return null;
  return readFileSync(abs, 'utf8').split('\n').length;
};

// 找一个「合法删条」的形态：已缩到 ≤ limit 的条目（闸打印「可出清单」，允许删）
const grad = entries.filter((e) => {
  const n = linesOf(e.file);
  return n !== null && n <= LIMIT;
});
// 再找「磁盘上没有」的形态（文件删了，清单该同步）
const stale = entries.filter((e) => linesOf(e.file) === null);

out.legitDelete = {
  limit: LIMIT,
  entryCount: entries.length,
  /** 形态一：文件已缩到 ≤ limit，豁免可合法移除（闸自己会打印「可出清单」）。 */
  graduated: grad.map((e) => ({ file: e.file, ceiling: e.ceiling, lines: linesOf(e.file) })),
  /** 形态二：文件不在磁盘上，豁免该被同步移除。 */
  stale: stale.map((e) => ({ file: e.file, ceiling: e.ceiling })),
};

// R94 判据的核验路径（逐字复制自 server/tests/file-size-ratchet-exempt-shrink.test.ts）
function exemptShrinkViolations(cur, anchor) {
  const res = [];
  const curFiles = new Set(cur.map((e) => e.file));
  for (const a of anchor) {
    if (!curFiles.has(a.file)) res.push(`${a.file}: 锚点里有这一条、当前清单里没有（删条 = 把尺子改小）`);
  }
  return res;
}
const anchor = JSON.parse(git(['show', 'HEAD:scripts/file-size-baseline.json'])).entries;

// 模拟：合法删掉 1 条「已缩到 ≤limit」的豁免
if (grad.length > 0) {
  const victim = grad[0];
  const forged = entries.filter((e) => e.file !== victim.file);
  const v = exemptShrinkViolations(forged, anchor);
  out.legitDelete.legitDeleteTrial = {
    victim: victim.file,
    lines: linesOf(victim.file),
    r94Violations: v.length,
    verdict: v.length > 0 ? 'R94 判据把合法删条判红 = 误杀' : 'R94 判据放行',
  };
} else {
  out.legitDelete.legitDeleteTrial = { note: '当前 0 条「可出清单」条目，需另造坏状态验证' };
}

// ---- B. R83-C5 点名的 4 类脏文件是否仍在 ----
const named = ['.self-upgrade/backlog.json', 'RSI-REVIEW-LOG-NEW.md', 'docs/review/round81-rsi-round.md', 'server/tests/studio'];
out.r83c5 = named.map((p) => {
  const status = git(['status', '--porcelain', '--', p]).trim();
  return { path: p, exists: existsSync(join(ROOT, p)), porcelain: status || '(clean)' };
});

// ---- C. R87-C3：managed loader 拦相对路径 node ----
out.r87c3 = {
  note: '本轮实测：cwd=server 跑 node scripts/_r95_facts.mjs → 被拦（Cannot find module .../server/node）；需 cwd=server 跑 node 后跟相对 server 根的路径',
  reproduces: true,
};

console.log(JSON.stringify(out, null, 2));
