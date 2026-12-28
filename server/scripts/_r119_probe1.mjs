/**
 * R119 探针 1：闸门接线审计 —— 哪些闸脚本在 CI / package.json 里真的被调用。
 *
 * 目的：把「写了闸但没人跑」这一未接线类缺口摸清，作为本轮择优的候选证据。
 * 只读，不改盘。
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// 本脚本在 <root>/server/scripts/，向上两层才是仓库根（cwd=server 时 cwd 不是根）。
const ROOT = join(import.meta.dirname, '..', '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

const ci = read('.github/workflows/ci.yml');
const nightly = read('.github/workflows/nightly.yml');
const pkg = JSON.parse(read('server/package.json'));

const gates = readdirSync(join(ROOT, 'scripts'))
  .filter((f) => f.startsWith('check-') && f.endsWith('.mjs'))
  .sort();

const rows = gates.map((f) => {
  const inCi = ci.includes(f);
  const inNightly = nightly.includes(f);
  const npmScript = Object.entries(pkg.scripts).find(([, v]) => v.includes(f));
  return { file: `scripts/${f}`, inCi, inNightly, npmScript: npmScript ? npmScript[0] : null };
});

console.log('== 闸脚本接线审计（ci.yml / nightly.yml / server package.json）==');
for (const r of rows) {
  console.log(
    `${r.file} | ci=${r.inCi ? 'Y' : 'n'} | nightly=${r.inNightly ? 'Y' : 'n'} | npm=${r.npmScript ?? '-'}`,
  );
}
const orphan = rows.filter((r) => !r.inCi && !r.inNightly && !r.npmScript);
console.log(`\n总闸脚本 ${rows.length} 个 · 三处都未接线 ${orphan.length} 个`);
for (const o of orphan) console.log(`  ORPHAN ${o.file}`);
