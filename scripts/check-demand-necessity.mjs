/**
 * 需求侧「不需要」闸 CLI（R143-C1 · attribution=human）。
 * 用法：node scripts/check-demand-necessity.mjs [--candidate=<json路径>] [--today=YYYY-MM-DD] [--json]
 * 无 --candidate 时只输出真实账本摘要；有候选人时按 NO_NEED 四类机械判定。
 */
import { readFileSync, existsSync } from 'node:fs';
import { assessNecessity, foldGapRecords } from './lib/demand-necessity.mjs';

const arg = (k, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : d;
};
const today = arg('today', new Date().toISOString().slice(0, 10));
const lines = (p) => (existsSync(p) ? readFileSync(p, 'utf8').split('\n') : []);

const gaps = foldGapRecords(lines('.self-upgrade/gaps.jsonl').filter(Boolean).flatMap((l, i) => {
  try { const j = JSON.parse(l); return [{ id: j.id || `GAP-${String(i + 1).padStart(2, '0')}`, ...j }]; } catch { return []; }
}));

function parseBlocked() {
  const out = [];
  let cur = null;
  for (const l of lines('docs/review/blocked-register.md')) {
    const h = /^## (BLK-\d+)/.exec(l);
    if (h) { cur = { id: h[1] }; out.push(cur); continue; }
    if (!cur) continue;
    const m = /^- (阻塞类型|关联单号|状态):\s*(.+)$/.exec(l);
    if (m) cur[{ 阻塞类型: 'type', 关联单号: 'gap_id', 状态: 'status' }[m[1]]] = m[2].trim();
  }
  return out.map((b) => ({ ...b, gap_id: (b.gap_id || '').split(/[,，]/).map((s) => s.trim())[0] || null }));
}

const deferred = lines('docs/review/defects.jsonl').filter(Boolean).flatMap((l) => {
  try { const j = JSON.parse(l); return j.status === 'deferred' ? [j] : []; } catch { return []; }
});

const criteria = lines('docs/review/round140-rsi-round.md')
  .filter((l) => /server\/tests\/[A-Za-z0-9_./-]+\.test\.ts/.test(l))
  .map((l) => /server\/tests\/[A-Za-z0-9_./-]+\.test\.ts/.exec(l)[0]);

const ctx = { gaps, blocked: parseBlocked(), deferred, criteria, today };
const candPath = arg('candidate', '');
if (candPath) {
  const c = JSON.parse(readFileSync(candPath, 'utf8'));
  const r = assessNecessity(Array.isArray(c) ? c[0] : c, ctx);
  if (process.argv.includes('--json')) console.log(JSON.stringify(r, null, 2));
  else console.log(`${r.decision} · ${r.reason} · ${r.evidence}`);
} else if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ today, totalGaps: gaps.length, openGaps: gaps.filter((g) => g.status === 'open').length,
    blocked: ctx.blocked.length, deferred: deferred.length, criteriaHints: criteria.length }, null, 2));
} else {
  console.log(`需求侧账本：gaps ${gaps.length}（open ${gaps.filter((g) => g.status === 'open').length}）| blocked ${ctx.blocked.filter((b) => b.status === 'blocked').length} | deferred ${deferred.length} | today=${today}`);
  console.log('用法：--candidate=<candidate.json> [--json] 判定 NEEDED / NO_NEED / UNKNOWN');
}
