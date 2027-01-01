/**
 * 需求侧闭环② 账本回灌建议 CLI（R144-C1 · attribution=human）。
 * 用法：node scripts/demand-refresh.mjs [--today=YYYY-MM-DD] [--check] [--json] [--dry-run] [--out=<path>]
 * 只读账本 → 生成 docs/review/demand-refresh-proposal.md；--check 逐字节复算比对。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { buildProposal } from './lib/demand-refresh.mjs';
import { foldGapRecords } from './lib/demand-necessity.mjs';

const arg = (k, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : d;
};
const OUT = arg('out', 'docs/review/demand-refresh-proposal.md');
const lines = (p) => (existsSync(p) ? readFileSync(p, 'utf8').split('\n') : []);

const gaps = foldGapRecords(lines('.self-upgrade/gaps.jsonl').filter(Boolean).flatMap((l, i) => {
  try { const j = JSON.parse(l); return [{ id: j.id || `GAP-${String(i + 1).padStart(2, '0')}`, ...j }]; } catch { return []; }
}));

const blocked = [];
let cur = null;
for (const l of lines('docs/review/blocked-register.md')) {
  const h = /^## (BLK-\d+)/.exec(l);
  if (h) { cur = { id: h[1] }; blocked.push(cur); continue; }
  if (!cur) continue;
  const m = /^- (阻塞类型|状态):\s*(.+)$/.exec(l);
  if (m) cur[{ 阻塞类型: 'type', 状态: 'status' }[m[1]]] = m[2].trim();
}

const deferred = lines('docs/review/defects.jsonl').filter(Boolean).flatMap((l) => {
  try { const j = JSON.parse(l); return j.status === 'deferred' ? [j] : []; } catch { return []; }
});

const criteriaFiles = execFileSync('git', ['ls-files', 'server/tests'], { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 })
  .split('\n').filter((f) => /\.test\.ts$/.test(f));

const ledgerScanDate = /最近扫描：\*\*(\d{4}-\d{2}-\d{2})/.exec(readFileSync('CAPABILITY-LEDGER.md', 'utf8'))?.[1] || '';
const hotspots = lines('docs/review/demand-snapshot.md')
  .filter((l) => /^\| (server|client|scripts)\//.test(l)).slice(0, 3)
  .map((l) => l.split('|').slice(1, 4).map((s) => s.trim()).join(' '));

const check = process.argv.includes('--check');
const existing = check && existsSync(OUT) ? readFileSync(OUT, 'utf8') : null;
const today = arg('today', /today=(\d{4}-\d{2}-\d{2})/.exec(existing || '')?.[1] || new Date().toISOString().slice(0, 10));

const r = buildProposal({ today, gaps, blocked, deferred, ledgerScanDate, criteriaFiles, hotspots });
if (check) {
  const ok = existing?.replace(/\r\n/g, '\n') === r.text;
  console.log(ok
    ? `[PASS] 需求侧回灌建议一致：核销候选 ${r.retireCandidates.length} / 新增草案 ${r.newCandidates.length} / 账本漂移 ${r.ledgerDriftDays} 天`
    : '[FAIL] 需求侧回灌建议与复算不一致');
  process.exitCode = ok ? 0 : 1;
} else if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ today, writes: r.writes, retire: r.retireCandidates.length, new: r.newCandidates.length, ledgerDriftDays: r.ledgerDriftDays }, null, 2));
} else if (!process.argv.includes('--dry-run')) {
  writeFileSync(OUT, r.text, 'utf8');
  console.log(`[OK] 已生成 ${OUT}：核销候选 ${r.retireCandidates.length} / 新增草案 ${r.newCandidates.length} / 账本漂移 ${r.ledgerDriftDays} 天`);
} else {
  console.log(`[dry-run] 核销候选 ${r.retireCandidates.length} / 新增草案 ${r.newCandidates.length} / 账本漂移 ${r.ledgerDriftDays} 天（未落盘）`);
}
