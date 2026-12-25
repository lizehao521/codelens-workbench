// Guardian R53 D4 reanchor 784 -> 786 (apply; user pre-authorized each round).
import { applyReanchor } from '../../scripts/reanchor-baseline.mjs';

const r = applyReanchor('.', '.self-upgrade/baseline.json', '.self-upgrade/baseline-audit.jsonl', {
  drift: true,
  added: true,
  reason: '轮 53 新增 2 判据（cross-review-merge / run-report-budget-finite）纳入 protected（784→786）',
  actor: 'reanchor-guardian-r53',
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
