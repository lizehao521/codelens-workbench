#!/usr/bin/env node
/**
 * 轮 95 · 判据判别力自证（R95-C1）
 *
 * 判据写完 8/8 全绿 —— 按 §18.4 不算交付。必须证明**判据本身能红**：
 * 在**真实坏状态**（临时副本里真删一条豁免、真把文件缩到 ≤limit）下跑判据本体，
 * 取红读数。
 *
 * 三个坏状态（对齐 `_r95_probe_gap.mjs`）：
 *   B1 合法删条①（文件真缩到 ≤limit）→ 判据必须**放行**（这是闸的合法出口，误杀 = 缺陷）
 *   B2 合法删条②（文件已从磁盘删除）→ 判据必须**放行**
 *   B3 真删条（文件仍在盘上 > limit）→ 判据必须**判红**（判别力）
 *
 * 判据本体在这里**逐字复制**（`exemptShrinkJudge`），不是 import ——
 * 与 R92-C1 同一口径：判据只读文本不 import，避免判据自己变成被测物。
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const TMP = join(ROOT, 'codelens-run', 'r95-judge');
const BASELINE_REL = 'scripts/file-size-baseline.json';
const LIMIT = JSON.parse(readFileSync(join(ROOT, BASELINE_REL), 'utf8')).limit ?? 300;
const SCAN_ROOTS = ['scripts', 'server/src', 'client/src', 'server/scripts', 'server/tests', 'client/tests'];

const diskLines = (root, rel) => {
  const abs = join(root, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').split('\n').length : null;
};

/** R95 判据本体（逐字复制自 tests/file-size-ratchet-exempt-shrink-legal.test.ts）。 */
function exemptShrinkJudge(entries, anchor, limit, disk) {
  const curFiles = new Set(entries.map((e) => e.file));
  const violations = [];
  const legal = [];
  for (const a of anchor) {
    if (curFiles.has(a.file)) continue;
    const n = disk(a.file);
    if (n === null) {
      legal.push({ file: a.file, kind: 'gone' });
      continue;
    }
    if (n <= limit) {
      legal.push({ file: a.file, kind: 'graduated' });
      continue;
    }
    violations.push(`${a.file}: 无据删条（文件仍在盘上且 > ${limit} 行）`);
  }
  return { violations, legal };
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
  // 判据本体在坏状态下跑（磁盘 = 该副本）
  const j = exemptShrinkJudge(b.entries, anchor, LIMIT, (rel) => diskLines(work, rel));
  // 闸也跑一遍做对照
  const gate = spawnSync('node', ['scripts/check-file-size.mjs'], { cwd: work, encoding: 'utf8' });
  const out = {
    victim,
    judgeViolations: j.violations.length,
    judgeLegal: j.legal.length,
    judgeVerdict: j.violations.length > 0 ? 'RED' : 'GREEN',
    gateExit: gate.status,
  };
  rmSync(work, { recursive: true, force: true });
  return out;
}

mkdirSync(TMP, { recursive: true });
const base = JSON.parse(readFileSync(join(ROOT, BASELINE_REL), 'utf8'));
const pickLive = (anchor) =>
  anchor.find((e) => {
    const n = diskLines(ROOT, e.file);
    return n !== null && n > LIMIT;
  });

const out = { limit: LIMIT, entryCount: base.entries.length, shapes: {} };

out.shapes['B1 合法删条①(文件缩到≤limit)'] = stage('b1', (work, b, anchor) => {
  const v = pickLive(anchor);
  const abs = join(work, v.file);
  writeFileSync(abs, readFileSync(abs, 'utf8').split('\n').slice(0, LIMIT - 1).join('\n'), 'utf8');
  b.entries = b.entries.filter((e) => e.file !== v.file);
  return v.file;
});

out.shapes['B2 合法删条②(文件已删)'] = stage('b2', (work, b, anchor) => {
  const v = pickLive(anchor);
  rmSync(join(work, v.file), { force: true });
  b.entries = b.entries.filter((e) => e.file !== v.file);
  return v.file;
});

out.shapes['B3 真删条(该拦)'] = stage('b3', (work, b, anchor) => {
  const v = pickLive(anchor);
  b.entries = b.entries.filter((e) => e.file !== v.file);
  return v.file;
});

out.shapes['G 干净树'] = {
  judgeViolations: exemptShrinkJudge(base.entries, base.entries, LIMIT, (rel) => diskLines(ROOT, rel)).violations.length,
  gateExit: spawnSync('node', [join(ROOT, 'scripts', 'check-file-size.mjs')], { cwd: ROOT, encoding: 'utf8' }).status,
};

rmSync(TMP, { recursive: true, force: true });
console.log(JSON.stringify(out, null, 2));
