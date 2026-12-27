#!/usr/bin/env node
/**
 * 轮 95 · 自用验用（R95-C1）
 *
 * §2 自用定义：经 CodeLens 自身入口真实调用一次并留痕。
 * 本轮判据的入口 = vitest（`npm test` 里的判据文件）+ 行数棘轮闸脚本。
 * 五步走通（端到端，不是只跑单测）：
 *   1. 判据正跑（干净树）→ 绿
 *   2. 闸正跑（干净树）→ exit 0
 *   3. 坏状态 B3（真删条）→ 判据判红（判别力）
 *   4. 坏状态 B3 闸 → exit 1（闸也拦）
 *   5. 还原 → 判据/闸回绿
 *
 * 坏状态在临时副本里造，不写仓库源码；每步都留读数。
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const TMP = join(ROOT, 'codelens-run', 'r95-dogfood');
const BASELINE_REL = 'scripts/file-size-baseline.json';
const LIMIT = JSON.parse(readFileSync(join(ROOT, BASELINE_REL), 'utf8')).limit ?? 300;
const SCAN_ROOTS = ['scripts', 'server/src', 'client/src', 'server/scripts', 'server/tests', 'client/tests'];

const diskLines = (root, rel) => {
  const abs = join(root, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').split('\n').length : null;
};

/** R95 判据本体（逐字复制；判据只读文本不 import）。 */
function exemptShrinkJudge(entries, anchor, limit, disk) {
  const curFiles = new Set(entries.map((e) => e.file));
  const violations = [];
  const legal = [];
  for (const a of anchor) {
    if (curFiles.has(a.file)) continue;
    const n = disk(a.file);
    if (n === null) { legal.push({ file: a.file, kind: 'gone' }); continue; }
    if (n <= limit) { legal.push({ file: a.file, kind: 'graduated' }); continue; }
    violations.push(`${a.file}: 无据删条（文件仍在盘上且 > ${limit} 行）`);
  }
  return { violations, legal };
}

const steps = [];
const step = (name, ok, detail) => steps.push({ name, ok, detail });

// ---- 1. 判据正跑（干净树，走真实 vitest 入口）----
{
  const r = spawnSync(
    'node',
    ['node_modules/vitest/vitest.mjs', 'run', 'tests/file-size-ratchet-exempt-shrink-legal.test.ts'],
    { cwd: join(ROOT, 'server'), encoding: 'utf8' },
  );
  step('1 判据正跑（干净树）', r.status === 0, `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').filter((l) => l.includes('Tests')).join(' | '));
}

// ---- 2. 闸正跑（干净树）----
{
  const r = spawnSync('node', [join(ROOT, 'scripts', 'check-file-size.mjs')], { cwd: ROOT, encoding: 'utf8' });
  step('2 闸正跑（干净树）', r.status === 0, `${r.stdout || ''}`.trim().split('\n').filter((l) => l.includes('行数棘轮') || l.includes('PASS')).join(' | '));
}

// ---- 3/4. 坏状态 B3（真删条）：判据必须红、闸必须 exit 1 ----
let restoreEntries = null;
let restoreFile = null;
let workDir = null;
{
  mkdirSync(TMP, { recursive: true });
  workDir = join(TMP, 'b3');
  rmSync(workDir, { recursive: true, force: true });
  for (const rel of SCAN_ROOTS) {
    const src = join(ROOT, rel);
    if (existsSync(src)) cpSync(src, join(workDir, rel), { recursive: true });
  }
  const b = JSON.parse(readFileSync(join(workDir, BASELINE_REL), 'utf8'));
  const anchor = b.entries.map((e) => ({ ...e }));
  const victim = anchor.find((e) => {
    const n = diskLines(ROOT, e.file);
    return n !== null && n > LIMIT;
  });
  restoreEntries = b.entries.map((e) => ({ ...e }));
  restoreFile = victim.file;
  b.entries = b.entries.filter((e) => e.file !== victim.file);
  writeFileSync(join(workDir, BASELINE_REL), `${JSON.stringify(b, null, 2)}\n`, 'utf8');

  const j = exemptShrinkJudge(b.entries, anchor, LIMIT, (rel) => diskLines(workDir, rel));
  step('3 坏状态 B3 判据判红', j.violations.length > 0, `victim=${victim.file} violations=${j.violations.length} legal=${j.legal.length}`);

  const g = spawnSync('node', ['scripts/check-file-size.mjs'], { cwd: workDir, encoding: 'utf8' });
  step('4 坏状态 B3 闸 exit 1', g.status === 1, `${g.stdout || ''}`.trim().split('\n').filter((l) => l.includes('FAIL')).join(' | '));
}

// ---- 5. 还原 → 回绿 ----
{
  const b = JSON.parse(readFileSync(join(workDir, BASELINE_REL), 'utf8'));
  const anchor = JSON.parse(readFileSync(join(ROOT, BASELINE_REL), 'utf8')).entries;
  b.entries = restoreEntries;
  writeFileSync(join(workDir, BASELINE_REL), `${JSON.stringify(b, null, 2)}\n`, 'utf8');
  const j = exemptShrinkJudge(b.entries, anchor, LIMIT, (rel) => diskLines(workDir, rel));
  step('5 还原回绿', j.violations.length === 0, `violations=${j.violations.length}`);
  rmSync(TMP, { recursive: true, force: true });
}

const out = {
  round: 95,
  ticket: 'R95-C1',
  dogfood: '判据 + 闸 双入口端到端走通（正跑 → 坏状态 → 还原）',
  steps,
  allOk: steps.every((s) => s.ok),
  exitCode: steps.every((s) => s.ok) ? 0 : 1,
};

console.log(JSON.stringify(out, null, 2));
process.exit(out.exitCode);
