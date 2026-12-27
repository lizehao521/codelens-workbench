#!/usr/bin/env node
/**
 * 轮 95 · 关键探测：R94-C1 的「尺子不许改小」判据会不会误杀**合法删条**。
 *
 * 背景：R94-C1（`server/tests/file-size-ratchet-exempt-shrink.test.ts`）判据 ① 的口径是
 * 「锚点里有、当前清单里没有的条目 = 删条 → 必须红」。它把**所有**删条都判红。
 * 但行数棘轮自己规定了两种**合法**删条：
 *   - 形态一（可出清单）：文件已缩到 ≤ limit，闸打印「可从豁免里移除」，允许删；
 *   - 形态二（清单孤儿同步）：文件被删除/改名，闸判孤儿红，要求「删除/重命名后必须同步清单」。
 * 如果 R94 判据把这两种也判红，那么**判据把闸规定的唯一合法出口堵死**，
 * 结果是豁免清单只增不减（棘轮失去收紧能力），或合法操作被逼成红测试。
 *
 * 形态一必须**忠实模拟**：真的把文件缩到 ≤ limit（临时副本里），再从清单删掉该条，
 * 否则读到的是「真删条」的红，不是「合法删条」的红 —— 那是假证据。
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const TMP = join(ROOT, 'codelens-run', 'r95-tmp');
const BASELINE_REL = 'scripts/file-size-baseline.json';
const LIMIT = JSON.parse(readFileSync(join(ROOT, BASELINE_REL), 'utf8')).limit ?? 300;

/** R94 判据的核验路径（逐字复制），用于不落盘取读数。 */
function exemptShrinkViolations(cur, anchor) {
  const out = [];
  const curFiles = new Set(cur.map((e) => e.file));
  for (const a of anchor) {
    if (!curFiles.has(a.file)) out.push(`${a.file}: 锚点里有这一条、当前清单里没有（删条 = 把尺子改小）`);
  }
  return out;
}
const linesOf = (rel) => {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').split('\n').length : null;
};
const baseline = JSON.parse(readFileSync(join(ROOT, BASELINE_REL), 'utf8'));
const anchor = baseline.entries;
const live = anchor.filter((e) => {
  const n = linesOf(e.file);
  return n !== null && n > LIMIT;
});

const out = {
  repo: {
    limit: LIMIT,
    entryCount: anchor.length,
    graduatedCount: anchor.filter((e) => {
      const n = linesOf(e.file);
      return n !== null && n <= LIMIT;
    }).length,
    staleCount: anchor.filter((e) => linesOf(e.file) === null).length,
    liveOverLimitCount: live.length,
  },
  shapes: {},
};

// ---- 形态一：忠实模拟「文件缩到 ≤limit → 豁免可出清单 → 合法删条」----
{
  const victim = live[0];
  const shrunk = `// 轮 95 探测：临时缩到 ${LIMIT} 行以内\n`.repeat(1).split('\n');
  const lines = readFileSync(join(ROOT, victim.file), 'utf8').split('\n');
  // 保留文件头 + 截断到 ≤ limit（这只是探针，不落仓库）。
  const short = lines.slice(0, LIMIT - 1);
  const afterShrinkEntries = anchor.filter((e) => e.file !== victim.file);
  const v = exemptShrinkViolations(afterShrinkEntries, anchor);
  out.shapes['形态一·合法删条(文件已缩到≤limit)'] = {
    victim: victim.file,
    linesBefore: linesOf(victim.file),
    linesAfterShrink: short.length,
    legalPerGate: short.length <= LIMIT,
    r94Violations: v.length,
    r94WouldFail: v.length > 0,
    sample: v.slice(0, 2),
    note: '闸会打印「可出清单 <file> 已缩到 N 行（≤300），可从豁免里移除」→ 删条是闸指定的合法出口',
  };
}

// ---- 形态二：文件已删除/改名 → 清单必须同步删（闸判孤儿）----
{
  const victim = live[1] ?? live[0];
  const afterDelete = anchor.filter((e) => e.file !== victim.file);
  const v = exemptShrinkViolations(afterDelete, anchor);
  out.shapes['形态二·合法删条(文件已删/改名后同步清单)'] = {
    victim: victim.file,
    r94Violations: v.length,
    r94WouldFail: v.length > 0,
    sample: v.slice(0, 2),
    note: '闸判孤儿红：「清单里有它、磁盘上没有：删除或重命名后必须同步清单」→ 同步删是唯一合法动作',
  };
}

// ---- 对照：真删条（R94 该拦的那条）----
{
  const victim = live[2] ?? live[0];
  const afterIllegal = anchor.filter((e) => e.file !== victim.file);
  const v = exemptShrinkViolations(afterIllegal, anchor);
  out.shapes['对照·真删条(该拦)'] = {
    victim: victim.file,
    victimLines: linesOf(victim.file),
    r94Violations: v.length,
    r94WouldFail: v.length > 0,
    sample: v.slice(0, 2),
  };
}

// ---- 闸侧读数：临时副本真跑一次「合法删条」（文件已缩到 ≤limit）----
{
  mkdirSync(TMP, { recursive: true });
  const work = join(TMP, 'gate-trial');
  rmSync(work, { recursive: true, force: true });
  for (const rel of ['scripts', 'server/src', 'client/src', 'server/scripts', 'server/tests', 'client/tests']) {
    const src = join(ROOT, rel);
    if (!existsSync(src)) continue;
    cpSync(src, join(work, rel), { recursive: true });
  }
  const b = JSON.parse(readFileSync(join(work, BASELINE_REL), 'utf8'));
  const victim = b.entries.find((e) => {
    const n = linesOf(e.file);
    return n !== null && n > LIMIT;
  });
  // 把 victim 文件截到 ≤ limit，再删掉它的豁免条目 —— 闸应当「允许」。
  const fileAbs = join(work, victim.file);
  const lines = readFileSync(fileAbs, 'utf8').split('\n');
  writeFileSync(fileAbs, lines.slice(0, LIMIT - 1).join('\n'), 'utf8');
  b.entries = b.entries.filter((e) => e.file !== victim.file);
  writeFileSync(join(work, BASELINE_REL), `${JSON.stringify(b, null, 2)}\n`, 'utf8');
  const r = spawnSync('node', ['scripts/check-file-size.mjs'], { cwd: work, encoding: 'utf8' });
  out.gateTrialLegit = {
    victim: victim.file,
    exitCode: r.status,
    tail: `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').slice(-3),
  };
  rmSync(TMP, { recursive: true, force: true });
}

console.log(JSON.stringify(out, null, 2));
