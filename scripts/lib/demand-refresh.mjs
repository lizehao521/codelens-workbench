/**
 * 需求侧闭环② 账本回灌建议纯函数层（R144-C1 · attribution=human）。
 *
 * 只读派生：输出「待人工核销 / 待人工确认」建议，绝不改写 gaps.jsonl 与 CAPABILITY-LEDGER.md。
 * 核销候选必须有判据证据；新增草案 ≤3 条；同输入逐字节稳定。
 */

import { foldGapRecords } from './demand-necessity.mjs';

const AREA_CRITERIA = {
  policy: 'server/tests/policy-empty-spin-gate.test.ts',
  iteration: 'server/tests/scripts/deferred-queue.test.ts',
  observability: 'server/tests/rsi-reflection-controller.test.ts',
  judge: 'server/tests/scripts/check-target-preflight.test.ts',
};

const day = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) ? Date.parse(s.slice(0, 10)) : NaN);

/** 生成可复算的回灌建议对象与文本。 */
export function buildProposal(ctx = {}) {
  const today = ctx.today || '';
  const gaps = foldGapRecords(ctx.gaps || []);
  const blocked = ctx.blocked || [];
  const deferred = ctx.deferred || [];
  const criteria = new Set(ctx.criteriaFiles || []);
  const hotspots = ctx.hotspots || [];
  const scan = ctx.ledgerScanDate || '未知';
  const scanMs = day(scan);
  const todayMs = day(today);
  const ledgerDriftDays = Number.isFinite(scanMs) && Number.isFinite(todayMs)
    ? Math.max(0, Math.floor((todayMs - scanMs) / 86_400_000)) : null;

  const retireCandidates = gaps
    .filter((g) => g.status === 'open' && AREA_CRITERIA[g.area] && criteria.has(AREA_CRITERIA[g.area]))
    .map((g) => ({
      gap_id: g.id,
      area: g.area,
      finding: g.finding,
      evidence: `判据文件 ${AREA_CRITERIA[g.area]} 覆盖 area=${g.area}`,
      action: '待人工核销',
    }));

  const newCandidates = [];
  for (const b of blocked.filter((x) => x.status === 'blocked').slice(0, 2)) {
    newCandidates.push({
      gap_id: /^BLK-/.test(b.id) ? b.id : `BLK-${b.id}`,
      evidence: `blocked-register 已有阻塞 ${b.id}（${b.type || 'unknown'}）`,
      recheck: `node scripts/check-blocked-register.mjs --check`,
      action: '待人工确认',
    });
  }
  if (ledgerDriftDays !== null && ledgerDriftDays > 0) {
    newCandidates.push({
      gap_id: 'LEDGER-DRIFT',
      evidence: `CAPABILITY-LEDGER 最近扫描 ${scan}，距 ${today} 漂移 ${ledgerDriftDays} 天`,
      recheck: 'npm run ledger:scan -- --json',
      action: '待人工确认',
    });
  }
  const trimmed = newCandidates.slice(0, 3);

  const N = '\n';
  const text = [
    '# 需求侧账本回灌建议（只读派生 · 待人工确认）',
    '',
    `> 口径日期 today=${today} · 复算命令 \`node scripts/demand-refresh.mjs --check\` · attribution=human。`,
    '> 本文件**不自动改写** `.self-upgrade/gaps.jsonl` 与 `CAPABILITY-LEDGER.md`（人所有 / append-only）；所有条目仅为待人工核销或待人工确认的建议。',
    '',
    '## ① 核销候选（open gap 已有判据覆盖）',
    '',
    '| gap_id | area | 证据 | 动作 |',
    '|---|---|---|---|',
    ...(retireCandidates.length
      ? retireCandidates.map((r) => `| ${r.gap_id} | ${r.area} | ${r.evidence} | ${r.action} |`)
      : ['| — | — | 无满足证据门槛的核销候选 | — |']),
    '',
    '## ② 新增候选草案（≤3 条，待人工确认）',
    '',
    '| 草案 id | 证据 | 复检命令 | 动作 |',
    '|---|---|---|---|',
    ...(trimmed.length
      ? trimmed.map((c) => `| ${c.gap_id} | ${c.evidence} | \`${c.recheck}\` | ${c.action} |`)
      : ['| — | 无新增候选 | — | — |']),
    '',
    '## ③ 账本漂移读数',
    '',
    `- CAPABILITY-LEDGER 最近扫描 ${scan}${ledgerDriftDays !== null ? `，距 ${today} 漂移 **${ledgerDriftDays} 天**` : ''}；复检命令 \`npm run ledger:scan -- --json\`（未跑，不伪造新扫描）。`,
    `- 代码量热点（来自 demand-snapshot）：${hotspots.join(' / ') || '—'}；blocked ${blocked.filter((x) => x.status === 'blocked').length} 条 / deferred ${deferred.length} 条。`,
    '',
  ].join(N);

  return { text, writes: [], retireCandidates, newCandidates: trimmed, ledgerDriftDays };
}
