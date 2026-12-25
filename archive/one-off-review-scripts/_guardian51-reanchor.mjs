// Guardian R51 D4 reanchor 778 -> 780 (apply; user pre-authorized each round).
import { applyReanchor } from '../../scripts/reanchor-baseline.mjs';

const r = applyReanchor('.', '.self-upgrade/baseline.json', '.self-upgrade/baseline-audit.jsonl', {
  drift: true,
  added: true,
  reason: '轮 51 新增 2 判据（hard-token-budget-fail-closed / run-report-cost-threshold-env）纳入 protected（778→780）',
  actor: 'reanchor-guardian-r51',
});
console.log(JSON.stringify({
  backupPath: r.backupPath,
  driftApplied: r.driftApplied,
  addedApplied: r.addedApplied,
  auditId: r.audit.auditId,
  before: r.audit.beforeSummary,
  after: r.audit.afterSummary,
  magnitude: r.audit.magnitude,
  anomaly: r.audit.anomaly,
}, null, 2));
