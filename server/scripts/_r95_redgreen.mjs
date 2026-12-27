#!/usr/bin/env node
/**
 * 轮 95 · 真实坏状态红绿取证（R95-C1）
 *
 * 为什么需要这个脚本：新判据第一版写完**6/6 立刻全绿** —— 按 §18.4 那是「绿」不是
 * 「红→绿」，不算交付。必须先把判据放到**真实坏状态**里拿到红读数，再改实现到绿。
 *
 * 三个坏状态（每个都在临时副本里造，绝不写仓库源码）：
 *   B1 合法删条①：某条豁免对应的文件**真缩到 ≤limit**，然后删掉该条豁免
 *                 —— 闸打印的「可出清单 … 可从豁免里移除」合法出口
 *   B2 合法删条②：某条豁免对应的文件**已从磁盘删除**，然后同步删掉该条豁免
 *                 —— 闸判孤儿红后要求的唯一合法动作
 *   B3 真删条：  文件**仍在盘上且 > limit**，删掉该条豁免 —— 该拦的那条
 *
 * 每个坏状态取三组读数：
 *   ① R94 旧核验路径（所有删条一律红）→ 预期 B1/B2/B3 全红（证明误杀）
 *   ② R95 新核验路径（有据放行 / 无据红）→ 预期 B1/B2 放行、B3 红
 *   ③ 闸本体退出码 → B1/B2 放行、B3 拦
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const TMP = join(ROOT, 'codelens-run', 'r95-redgreen');
const BASELINE_REL = 'scripts/file-size-baseline.json';
const LIMIT = JSON.parse(readFileSync(join(ROOT, BASELINE_REL), 'utf8')).limit ?? 300;
const SCAN_ROOTS = ['scripts', 'server/src', 'client/src', 'server/scripts', 'server/tests', 'client/tests'];

const diskLines = (root, rel) => {
  const abs = join(root, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').split('\n').length : null;
};

/** R94 旧核验路径：锚点里有、当前没有 → 一律红。 */
function r94Violations(entries, anchor) {
  const cur = new Set(entries.map((e) => e.file));
  return anchor.filter((a) => !cur.has(a.file)).map((a) => `${a.file}: 锚点里有、当前没有`);
}

/** R95 新核验路径：有据（磁盘已不存在 / 已缩到 ≤limit）放行，无据红。 */
function r95Violations(entries, anchor, root) {
  const cur = new Set(entries.map((e) => e.file));
  const out = [];
  for (const a of anchor) {
    if (cur.has(a.file)) continue;
    const n = diskLines(root, a.file);
    const legal = n === null || n <= LIMIT;
    if (!legal) out.push(`${a.file}: 无据删条（文件仍在盘上且 > ${LIMIT} 行）`);
  }
  return out;
}

function stage(name, mutate) {
  const work = join(TMP, name);
  rmSync(work, { recursive: true, force: true });
  for (const rel of SCAN_ROOTS) {
    const src = join(ROOT, rel);
    if (existsSync(src)) cpSync(src, join(work, rel), { recursive: true });
  }
  const b = JSON.parse(readFileSync(join(work, BASELINE_REL), 'utf8'));
  const anchor = b.entries.map((e) => ({ ...e }));
  const victim = mutate(work, b, anchor);
  writeFileSync(join(work, BASELINE_REL), `${JSON.stringify(b, null, 2)}\n`, 'utf8');
  const gate = spawnSync('node', ['scripts/check-file-size.mjs'], { cwd: work, encoding: 'utf8' });
  const r = {
    victim,
    r94Violations: r94Violations(b.entries, anchor).length,
    r95Violations: r95Violations(b.entries, anchor, work).length,
    gateExit: gate.status,
    gateTail: `${gate.stdout || ''}${gate.stderr || ''}`.trim().split('\n').slice(-2),
  };
  rmSync(work, { recursive: true, force: true });
  return r;
}

mkdirSync(TMP, { recursive: true });
const base = JSON.parse(readFileSync(join(ROOT, BASELINE_REL), 'utf8'));
const pickLive = (anchor) =>
  anchor.find((e) => {
    const n = diskLines(ROOT, e.file);
    return n !== null && n > LIMIT;
  });

const out = { limit: LIMIT, entryCount: base.entries.length, shapes: {} };

out.shapes['B1 合法删条①(文件真缩到≤limit后删豁免)'] = stage('b1', (work, b, anchor) => {
  const victim = pickLive(anchor);
  const abs = join(work, victim.file);
  writeFileSync(abs, readFileSync(abs, 'utf8').split('\n').slice(0, LIMIT - 1).join('\n'), 'utf8');
  b.entries = b.entries.filter((e) => e.file !== victim.file);
  return victim.file;
});

out.shapes['B2 合法删条②(文件已删·同步删清单)'] = stage('b2', (work, b, anchor) => {
  const victim = pickLive(anchor);
  rmSync(join(work, victim.file), { force: true });
  b.entries = b.entries.filter((e) => e.file !== victim.file);
  return victim.file;
});

out.shapes['B3 真删条(该拦)'] = stage('b3', (work, b, anchor) => {
  const victim = pickLive(anchor);
  b.entries = b.entries.filter((e) => e.file !== victim.file);
  return victim.file;
});

// G 干净树
out.shapes['G 干净树'] = {
  r94Violations: r94Violations(base.entries, base.entries).length,
  r95Violations: r95Violations(base.entries, base.entries, ROOT).length,
  gateExit: spawnSync('node', [join(ROOT, 'scripts', 'check-file-size.mjs')], { cwd: ROOT, encoding: 'utf8' }).status,
};

rmSync(TMP, { recursive: true, force: true });
console.log(JSON.stringify(out, null, 2));
