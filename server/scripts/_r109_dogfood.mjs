#!/usr/bin/env node
/**
 * _r109_dogfood.mjs —— 轮 109 自用验用（R109-C1）：经 CodeLens 自己的闸链真跑一遍。
 *
 * 检 8 项（FAIL=0 才算过）：
 *   1) manifest.closed = 20（R107-C1 5 + R109-C1 15），entries 仍 0
 *   2) 盘上 20 份 .repro.mjs 全部被 entries ∪ closed 认领（孤儿 0）
 *   3) --verify exit 0 且 counts 全 0（读数不变）
 *   4) gate-debt --coverage stale 0 / manifestKeys 0（entries 空）
 *   5) gate-debt --reconcile 与本轮 probe unchanged=true
 *   6) 12 条 fixed 销账的 verifyAt.state=fixed；3 条 still-red 的 reason 含「基线」「非回归」
 *   7) 3 条 still-red 的 (rule,file) 在 review-baseline 同键 = 3（delta 0，非回归）
 *   8) 反向探针：verifyManifest 对含 1 条无据空 catch 的 entries 仍判 still-red（判别力在）
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { verifyManifest } from '../../scripts/review/lib/repro-spec.mjs';

const root = process.cwd();
const reproDir = path.join(root, 'docs', 'review', 'repro');
const manifest = JSON.parse(readFileSync(path.join(reproDir, 'manifest.json'), 'utf8'));
const baseline = JSON.parse(readFileSync(path.join(root, 'scripts', 'review', 'review-baseline.json'), 'utf8'));

const results = [];
const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail: String(detail) });

// 1
check('① closed=20 / entries=0',
  manifest.closed.length === 20 && manifest.entries.length === 0,
  `closed=${manifest.closed.length} entries=${manifest.entries.length} countsAfterClose=${JSON.stringify(manifest.countsAfterClose)}`);

// 2
const disk = readdirSync(reproDir).filter((f) => f.endsWith('.repro.mjs')).map((f) => `docs/review/repro/${f}`);
const claimed = new Set([...manifest.entries.map((e) => e.file), ...manifest.closed.map((c) => c.file)]);
const orphanList = disk.filter((f) => !claimed.has(f));
check('② 孤儿=0', orphanList.length === 0 && disk.length === 20, `disk=${disk.length} orphans=${JSON.stringify(orphanList)}`);

// 3
const v = spawnSync(process.execPath, [path.join(root, 'scripts', 'review', 'repro-test.mjs'), '--verify', '--json'], {
  cwd: root, encoding: 'utf8', timeout: 60000,
});
let vj = {};
try { vj = JSON.parse(v.stdout); } catch { /* empty */ }
check('③ --verify exit 0 / counts 全 0',
  v.status === 0 && JSON.stringify(vj.counts) === JSON.stringify({ entries: 0, stillRed: 0, fixed: 0, error: 0 }),
  `exit=${v.status} counts=${JSON.stringify(vj.counts)}`);

// 4
const cov = spawnSync(process.execPath, [path.join(root, 'scripts', 'review', 'gate-debt.mjs'), '--coverage', '--json'], {
  cwd: root, encoding: 'utf8', timeout: 60000,
});
let cj = {};
try { cj = JSON.parse(cov.stdout); } catch { /* empty */ }
check('④ --coverage stale 0 / manifestKeys 0',
  cov.status === 0 && cj.totals && cj.totals.staleManifestKeys === 0 && cj.totals.manifestKeys === 0,
  `exit=${cov.status} totals=${JSON.stringify(cj.totals)}`);

// 5
const rec = spawnSync(process.execPath, [
  path.join(root, 'scripts', 'review', 'gate-debt.mjs'), '--reconcile',
  '--report', 'docs/review/round109-gate-probe.json', '--json',
], { cwd: root, encoding: 'utf8', timeout: 60000 });
let rj = {};
try { rj = JSON.parse(rec.stdout); } catch { /* empty */ }
check('⑤ --reconcile unchanged=true',
  rec.status === 0 && rj.unchanged === true,
  `exit=${rec.status} unchanged=${rj.unchanged} counts=${JSON.stringify(rj.counts)}`);

// 6
const r109 = manifest.closed.filter((c) => c.closedIn === 'R109-C1');
const fixed12 = r109.filter((c) => c.verifyAt?.state === 'fixed');
const red3 = r109.filter((c) => c.verifyAt?.state === 'still-red');
const reasonsOk = red3.every((c) => String(c.reason).includes('基线') && String(c.reason).includes('非回归'));
check('⑥ 12 fixed / 3 still-red，still-red 理由写清「基线」「非回归」',
  fixed12.length === 12 && red3.length === 3 && reasonsOk,
  `fixed=${fixed12.length} stillRed=${red3.length} reasonsOk=${reasonsOk}`);

// 7
const baseCount = baseline.byRuleFile?.['Q2L-high-cyclomatic']?.['client/src/components/kernel/JudgePanelModal.tsx'];
check('⑦ 3 条 still-red 在 baseline 同键 = 3（delta 0 → 非回归）',
  baseCount === 3 && red3.length - baseCount === 0,
  `baseline=${baseCount} now=${red3.length} delta=${red3.length - baseCount}`);

// 8
const dir = mkdtempSync(path.join(tmpdir(), 'codelens-r109-'));
const target = path.join(dir, 'bare.ts');
writeFileSync(target, 'export function f(): number {\n  try { return 1; } catch {\n  }\n  return 0;\n}\n');
const probe = verifyManifest({
  schema: 'codelens-repro-manifest/v1',
  entries: [{ slug: 'probe-bare', spec: { schema: 'codelens-repro/v1', rule: 'L2Q-empty-catch', file: target, line: 2, symbol: 'f', kind: 'rule-hit' } }],
}, { root });
check('⑧ 反向探针：无据空 catch 仍判 still-red（判别力在）',
  probe.counts.stillRed === 1 && probe.entries[0].state === 'still-red',
  `counts=${JSON.stringify(probe.counts)} state=${probe.entries[0].state}`);

// 追加：git 跟踪（销账不删文件）
const tracked = new Set(
  execFileSync('git', ['ls-files', 'docs/review/repro'], { cwd: root, encoding: 'utf8' }).split('\n').map((s) => s.trim()).filter(Boolean),
);
const untracked = disk.filter((f) => !tracked.has(f));
check('⑨ 20 份判据全部入库（未跟踪 0）', untracked.length === 0, `untracked=${JSON.stringify(untracked)}`);

const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`[${r.ok ? 'PASS' : 'FAIL'}] ${r.name} — ${r.detail}`);
console.log(`FAIL=${failed.length}/${results.length}`);
process.exit(failed.length === 0 ? 0 : 1);
