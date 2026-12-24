import { applyReanchor } from '../../scripts/reanchor-baseline.mjs';

const r = applyReanchor('.', '.self-upgrade/baseline.json', '.self-upgrade/baseline-audit.jsonl', {
  drift: true,
  added: true,
  reason: '轮 48 新增 2 判据（heldout-p2-intercept-guard / trial-health-usage-finite）纳入 protected（771→773）',
  actor: 'reanchor-guardian-r48',
});
console.log(JSON.stringify({
  backupPath: r.backupPath,
  driftApplied: r.driftApplied,
  addedApplied: r.addedApplied,
  audit: r.audit,
}, null, 2));
