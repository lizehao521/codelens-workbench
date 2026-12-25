import { analyze } from '../../scripts/reanchor-baseline.mjs';
import { readFileSync } from 'node:fs';

const baseline = JSON.parse(readFileSync('.self-upgrade/baseline.json', 'utf8'));
const a = analyze('.', baseline);
const baseCount = Object.keys(baseline.protected ?? {}).length;
const curCount = Object.keys(a.current).length;
console.log(JSON.stringify({
  baselineCount: baseCount,
  currentCount: curCount,
  driftCount: a.drift.length,
  missingCount: a.missing.length,
  added: a.added,
  drift: a.drift,
}, null, 2));
