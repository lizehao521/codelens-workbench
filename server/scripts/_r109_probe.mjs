#!/usr/bin/env node
/**
 * _r109_probe.mjs —— 轮 109 诊断探针（只读）：盘上 .repro.mjs 归属对账。
 *
 * 目的：核实 R108-C2 的裁定事实——15 份 .repro.mjs 在盘上但不在 manifest
 * （entries=0 / closed=5），逐条真跑拿 state，并把 (rule,file) 与
 * review-baseline.json / gate-debt.json 对账。
 *
 * 只读：不写 manifest、不改码、不改基线。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const reproDir = path.join(root, 'docs', 'review', 'repro');
const files = readdirSync(reproDir).filter((f) => f.endsWith('.repro.mjs')).sort();
const manifest = JSON.parse(readFileSync(path.join(reproDir, 'manifest.json'), 'utf8'));
const baseline = JSON.parse(readFileSync(path.join(root, 'scripts', 'review', 'review-baseline.json'), 'utf8'));
const ledger = JSON.parse(readFileSync(path.join(root, 'docs', 'review', 'gate-debt.json'), 'utf8'));

const inEntries = new Set((manifest.entries || []).map((e) => e.file));
const inClosed = new Set((manifest.closed || []).map((c) => c.file));

const rows = [];
for (const f of files) {
  const rel = `docs/review/repro/${f}`;
  const slug = f.replace(/\.repro\.mjs$/, '');
  const r = spawnSync(process.execPath, [path.join(reproDir, f)], { cwd: root, encoding: 'utf8', timeout: 120000 });
  const state = r.status === 0 ? 'green' : r.status === 1 ? 'red' : 'error';
  const rule = slug.split('__')[0];
  const tail = slug.split('__')[1] || '';
  // spec.file 不能从 slug 还原全路径 → 从脚本正文的 SPEC 取
  const src = readFileSync(path.join(reproDir, f), 'utf8');
  const m = src.match(/"file":\s*"([^"]+)"/);
  const specFile = m ? m[1] : null;
  const line = Number((src.match(/"line":\s*(\d+)/) || [])[1] || 0);
  const owned = inEntries.has(rel) ? 'entries' : inClosed.has(rel) ? 'closed' : 'ORPHAN';
  rows.push({
    slug,
    file: rel,
    state,
    owned,
    rule,
    specFile,
    line,
    base: baseline.byRuleFile?.[rule]?.[specFile] ?? null,
    inDebtLedger: ledger.items.some((i) => i.rule === rule && i.file === specFile),
    detail: String(r.status === 0 ? r.stdout : r.stderr).trim().split('\n')[0] ?? '',
    tail,
  });
}

const orphans = rows.filter((r) => r.owned === 'ORPHAN');
console.log(JSON.stringify({
  manifestEntries: (manifest.entries || []).length,
  manifestClosed: (manifest.closed || []).length,
  diskRepros: files.length,
  orphanCount: orphans.length,
  byOrphanState: orphans.reduce((a, r) => ((a[r.state] = (a[r.state] || 0) + 1), a), {}),
  rows,
}, null, 2));
