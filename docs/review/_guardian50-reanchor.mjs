import { applyReanchor } from '../../scripts/reanchor-baseline.mjs';

const r = applyReanchor('.', '.self-upgrade/baseline.json', '.self-upgrade/baseline-audit.jsonl', {
  drift: true,
  added: true,
  reason: '轮 50 新增 2 判据（run-report-cost-finite / run-state-cost-intake-finite）纳入 protected（776→778）',
  actor: 'reanchor-guardian-r50',
});
console.log(JSON.stringify({
  backupPath: r.backupPath,
  driftApplied: r.driftApplied,
  addedApplied: r.addedApplied,
  audit: r.audit,
}, null, 2));
