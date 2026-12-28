#!/usr/bin/env node
/**
 * _r109_apply.mjs —— 轮 109 · R109-C1 执行：把 15 份孤儿 .repro.mjs 逐条裁定销账
 * 写入 docs/review/repro/manifest.json 的 closed[]（entries 保持 0，counts 生成快照不改写）。
 *
 * 裁定依据（实测，非推断）：
 *   - 12 份 L2Q-empty-catch → verifyManifest 判 fixed（非 drifted）→ 销账；
 *   - 3 份 Q2L-high-cyclomatic @ JudgePanelModal.tsx → still-red，但 review-baseline
 *     同键 = 3（now 3）→ delta 0 → 不是回归 → 不进 gate-debt 台账 → 裁定销账并写明理由。
 *
 * 只写 manifest.json（写前自动备份由工具层落 codelens-run/backups/）。
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { verifyManifest } from '../../scripts/review/lib/repro-spec.mjs';

const root = process.cwd();
const reproDir = path.join(root, 'docs', 'review', 'repro');
const manifestPath = path.join(reproDir, 'manifest.json');
const baselinePath = path.join(root, 'scripts', 'review', 'review-baseline.json');

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));

const claimedBefore = new Set([
  ...(manifest.entries || []).map((e) => e.file),
  ...(manifest.closed || []).map((c) => c.file),
]);

const files = readdirSync(reproDir).filter((f) => f.endsWith('.repro.mjs')).sort();
const entries = [];
for (const f of files) {
  const rel = `docs/review/repro/${f}`;
  if (claimedBefore.has(rel)) continue;
  const src = readFileSync(path.join(reproDir, f), 'utf8');
  const m = src.match(/const SPEC = (\{[\s\S]*?\n\});/);
  if (!m) throw new Error(`未能从 ${rel} 解析 SPEC`);
  entries.push({ slug: f.replace(/\.repro\.mjs$/, ''), file: rel, spec: JSON.parse(m[1]) });
}

const v = verifyManifest({ schema: 'codelens-repro-manifest/v1', entries }, { root });
if (v.counts.error !== 0) throw new Error(`15 份孤儿判据有 ${v.counts.error} 条 error，拒绝销账`);

const stateBySlug = new Map(v.entries.map((e) => [e.slug, e]));
const baseCount = baseline.byRuleFile?.['Q2L-high-cyclomatic']?.['client/src/components/kernel/JudgePanelModal.tsx'] ?? null;
if (baseCount !== 3) throw new Error(`裁定事实变了：baseline 同键 = ${baseCount}（期望 3）`);

const closedAt = new Date().toISOString();
const added = entries.map(({ slug, file, spec }) => {
  const e = stateBySlug.get(slug);
  const state = e ? e.state : 'error';
  const reason =
    state === 'fixed'
      ? `R109-C1 裁定销账：verifyManifest 实测 fixed（非 drifted）——该行不再命中 ${spec.rule}，复现不成立（与 R107-C1 同口径：判据不退、红线未抹平）。`
      : state === 'still-red'
        ? `R109-C1 裁定销账：实测仍红（${spec.rule} @ ${spec.file}:${spec.line}），但 review-baseline 同键 = 3（now = 3）→ delta 0，非本轮回归、不进 gate-debt 台账（台账只收 regression）→ 裁定为「基线内已知项，非回归」销账；仍红的度量义务留在 review-baseline 棘轮上，不因销账而消失。`
        : `R109-C1 裁定销账：异常状态 ${state}（见 verifyAt.detail）。`;
  return {
    slug,
    closedAt,
    closedIn: 'R109-C1',
    reason,
    verifyAt: {
      state,
      detail: e ? String(e.detail) : '',
      counts: v.counts,
    },
    file,
    spec,
  };
});

manifest.closed = [...(manifest.closed || []), ...added];
manifest.countsAfterClose = { entries: (manifest.entries || []).length, stillRed: 0, fixed: 0, error: 0 };
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`R109-C1 apply：closed ${manifest.closed.length} 条（+${added.length}）｜verify 读数 entries ${v.counts.entries} / stillRed ${v.counts.stillRed} / fixed ${v.counts.fixed} / error ${v.counts.error}`);
