// Guardian R52 D4 reanchor 780 -> 784 (apply; user pre-authorized each round).
import { applyReanchor } from '../../scripts/reanchor-baseline.mjs';

const r = applyReanchor('.', '.self-upgrade/baseline.json', '.self-upgrade/baseline-audit.jsonl', {
  drift: true,
  added: true,
  reason: '轮 52 新增 4 判据（convergence-digest-json-equivalence / hard-gate-nonfinite-fail-closed / run-state-finish-duration-finite / token-budget-adjustment-wiring）纳入 protected（780→784）',
  actor: 'reanchor-guardian-r52',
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
