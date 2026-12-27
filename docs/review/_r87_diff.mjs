// 轮 87 对账：比对改前/改后的 failed 名单，判定「本轮引入红」。
// 判定口径（§18 / §5 基线豁免）：基线已有的红不阻塞；本轮引入的红 = 改后有、改前没有。
// 运行：node docs/review/_r87_diff.mjs <before.json> <after.json>
import { readFileSync } from 'node:fs';

function names(file) {
  const r = JSON.parse(readFileSync(file, 'utf8'));
  const out = [];
  for (const s of r.testResults ?? []) {
    for (const t of s.assertionResults ?? []) {
      if (t.status === 'failed') out.push(`${s.name.split(/[\\/]/).slice(-2).join('/')} :: ${t.fullName}`);
    }
  }
  return out.sort();
}

const [before, after] = process.argv.slice(2);
if (!before || !after) {
  console.error('用法：node docs/review/_r87_diff.mjs <before.json> <after.json>');
  process.exit(2);
}
const b = names(before);
const a = names(after);
const added = a.filter((n) => !b.includes(n));
const removed = b.filter((n) => !a.includes(n));

console.log(JSON.stringify({
  beforeFailed: b.length,
  afterFailed: a.length,
  newlyIntroducedRed: added,
  newlyFixedRed: removed,
  verdict: added.length === 0 ? 'PASS（本轮引入红 = 0）' : 'FAIL（本轮引入红）',
}, null, 2));
process.exit(added.length === 0 ? 0 : 1);
