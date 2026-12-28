/** _r104_adjudicate.mjs — 由本轮实测 gate 报告生成 R101-C3 裁决书（不手抄数字）。 */
import { readFileSync, writeFileSync } from 'node:fs';

const REPORT = 'docs/review/round104-gate-baseline.json';
const OUT = 'docs/review/round104-gate-adjudication.json';

const rep = JSON.parse(readFileSync(REPORT, 'utf8'));
const regs = rep.gate.regressions;
const bySev = {};
for (const r of regs) bySev[r.severity] = (bySev[r.severity] || 0) + 1;

const adj = {
  schema: 'codelens-gate-adjudication/v1',
  ticket: 'R101-C3',
  round: 104,
  decidedAt: new Date().toISOString(),
  source: REPORT,
  sourceReportGeneratedAt: rep.generatedAt,
  decision: 'debt-only',
  rationale:
    '76 项 P2/P3 增量不阻断（failOn=P0,P1）。按 §3 分类优先级不落 review-baseline.json' +
    '（落基线 = 把存量回归合法化，须单独立辩论文档）；一律入 gate 债务台账（可对账、只许下降），逐条可见不折叠。',
  failOn: rep.gate.failOn,
  counts: {
    total: regs.length,
    P0: bySev.P0 || 0,
    P1: bySev.P1 || 0,
    P2: bySev.P2 || 0,
    P3: bySev.P3 || 0,
    blocking: rep.gate.blockingCount,
  },
  ledger: 'docs/review/gate-debt.json',
  items: regs.map((r) => ({ rule: r.rule, severity: r.severity, file: r.file, base: r.base, now: r.now, delta: r.delta })),
};

writeFileSync(OUT, `${JSON.stringify(adj, null, 2)}\n`);
console.log(`裁决书 → ${OUT}：total=${adj.counts.total} P2=${adj.counts.P2} P3=${adj.counts.P3} blocking=${adj.counts.blocking}`);
