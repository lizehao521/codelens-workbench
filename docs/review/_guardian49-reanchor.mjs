import { applyReanchor } from '../../scripts/reanchor-baseline.mjs';

const r = applyReanchor('.', '.self-upgrade/baseline.json', '.self-upgrade/baseline-audit.jsonl', {
  drift: true,
  added: true,
  reason: '轮 49 新增 3 判据（occupancy-ratio-finite / slot-usage-finite / thinking-downgrade-finite）纳入 protected（773→776）',
  actor: 'reanchor-guardian-r49',
});
console.log(JSON.stringify({
  backupPath: r.backupPath,
  driftApplied: r.driftApplied,
  addedApplied: r.addedApplied,
  audit: r.audit,
}, null, 2));
