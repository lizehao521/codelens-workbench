// Guardian R51 read-only D4 analyze reproduction (no apply).
import { readFileSync } from 'node:fs';
import { analyze } from '../../scripts/reanchor-baseline.mjs';

const baseline = JSON.parse(readFileSync('.self-upgrade/baseline.json', 'utf8'));
const a = analyze('.', baseline);
console.log(JSON.stringify({
  baselineCount: Object.keys(baseline.protected ?? {}).length,
  currentCount: Object.keys(a.current).length,
  driftCount: a.drift.length,
  missingCount: a.missing.length,
  added: a.added,
  drift: a.drift,
}, null, 2));
