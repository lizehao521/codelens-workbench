#!/usr/bin/env node
/**
 * _r109_probe2.mjs —— 轮 109 诊断探针 ②（只读）：
 * 把盘上 15 份「孤儿」.repro.mjs 的 SPEC 抠出来，用 verifyManifest 重算权威 state
 * （含 drifted 判定），而不是只看脚本自打印的 GREEN/RED。
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { verifyManifest } from '../../scripts/review/lib/repro-spec.mjs';

const root = process.cwd();
const reproDir = path.join(root, 'docs', 'review', 'repro');
const files = readdirSync(reproDir).filter((f) => f.endsWith('.repro.mjs')).sort();
const manifest = JSON.parse(readFileSync(path.join(reproDir, 'manifest.json'), 'utf8'));
const owned = new Set([...(manifest.entries || []).map((e) => e.file), ...(manifest.closed || []).map((c) => c.file)]);

const entries = [];
for (const f of files) {
  const rel = `docs/review/repro/${f}`;
  if (owned.has(rel)) continue;
  const src = readFileSync(path.join(reproDir, f), 'utf8');
  const m = src.match(/const SPEC = (\{[\s\S]*?\n\});/);
  if (!m) { entries.push({ slug: f, spec: null }); continue; }
  entries.push({ slug: f.replace(/\.repro\.mjs$/, ''), spec: JSON.parse(m[1]) });
}

const v = verifyManifest({ schema: 'codelens-repro-manifest/v1', entries }, { root });
const byState = {};
for (const e of v.entries) byState[e.state] = (byState[e.state] || 0) + 1;
console.log(JSON.stringify({
  orphans: entries.length,
  ok: v.ok,
  counts: v.counts,
  byState,
  drifted: v.drifted,
  reds: v.entries.filter((e) => e.state === 'still-red').map((e) => `${e.rule} @ ${e.file}:${e.line} — ${e.detail}`),
  fixeds: v.entries.filter((e) => e.state === 'fixed').map((e) => `${e.rule} @ ${e.file}:${e.line}`),
}, null, 2));
