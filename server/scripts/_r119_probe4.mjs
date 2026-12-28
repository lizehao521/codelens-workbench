/**
 * R119 探针 4：把「闸脚本 → 根 package.json 脚本名 → ci.yml 引用」三条链路对账。
 * 只读。
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

const ci = read('.github/workflows/ci.yml');
const nightly = read('.github/workflows/nightly.yml');
const rootPkg = JSON.parse(read('package.json'));
const serverPkg = JSON.parse(read('server/package.json'));
const allScripts = { ...rootPkg.scripts, ...Object.fromEntries(
  Object.entries(serverPkg.scripts).map(([k, v]) => [`server:${k}`, v]),
) };

const gates = readdirSync(join(ROOT, 'scripts')).filter((f) => f.startsWith('check-') && f.endsWith('.mjs')).sort();

let unwired = 0;
for (const g of gates) {
  const names = Object.entries(allScripts).filter(([, v]) => v.includes(g)).map(([k]) => k);
  const direct = ci.includes(g) || nightly.includes(g);
  const indirect = names.filter((n) => ci.includes(n.replace('server:', '')) || nightly.includes(n.replace('server:', '')));
  const wired = direct || indirect.length > 0;
  if (!wired) unwired += 1;
  console.log(`${g} | npm=${names.join(',') || '-'} | ciDirect=${direct} | ciIndirect=${indirect.join(',') || '-'} | ${wired ? 'WIRED' : 'UNWIRED'}`);
}
console.log(`\n闸脚本 ${gates.length} 个 · 未接线 ${unwired} 个`);
