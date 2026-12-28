/**
 * 轮 112 诊断探针 2：广扫「闸门空转 / 自检恒真 / 有测无人跑」候选。
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const read = (p) => readFileSync(resolve(ROOT, p), 'utf8');

const pkg = JSON.parse(read('package.json'));
const ci = read('.github/workflows/ci.yml');
const allCi = readdirSync(resolve(ROOT, '.github/workflows')).map((f) => read(`.github/workflows/${f}`)).join('\n');

console.log('== A) package.json scripts 未被 CI / workflows 引用 ==');
for (const [name, cmd] of Object.entries(pkg.scripts || {})) {
  const used = allCi.includes(`npm run ${name}`) || allCi.includes(`npm run --silent ${name}`) || allCi.includes(`run ${name}`);
  if (!used) console.log(`  ${name.padEnd(34)} -> ${cmd}`);
}

console.log('\n== B) scripts/ 下带 --check / --self-test 但 CI 未引用 ==');
function walk(dir, acc = []) {
  if (!existsSync(resolve(ROOT, dir))) return acc;
  for (const e of readdirSync(resolve(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) { walk(rel, acc); continue; }
    if (e.name.endsWith('.mjs')) acc.push(rel);
  }
  return acc;
}
for (const f of [...walk('scripts'), ...walk('server/scripts')]) {
  const t = read(f);
  if (!t.includes('--check') && !t.includes('--self-test')) continue;
  const base = f.split('/').pop();
  const inCi = allCi.includes(base);
  console.log(`  ${inCi ? '[CI]' : '[  ]'} ${f}`);
}

console.log('\n== C) gate-debt --check 覆盖的纯函数 vs lib 导出 ==');
const lib = read('scripts/review/lib/gate-debt.mjs');
const exportsList = [...lib.matchAll(/^export (?:function|const) (\w+)/gm)].map((m) => m[1]);
const cli = read('scripts/review/gate-debt.mjs');
for (const e of exportsList) {
  const behavior = new RegExp(`check\\w*Self|\\(\\)\\s*;`).test('') ;
  console.log(`  ${e.padEnd(24)} CLI 引用=${cli.includes(e)}`);
}

console.log('\n== D) checkDebtCoverageSelf 的夹具数（多夹具覆盖？） ==');
const selfSrc = lib.slice(lib.indexOf('export function checkDebtCoverageSelf'));
console.log(`  夹具里 items 出现次数 = ${(selfSrc.match(/items:/g) || []).length}（1 = 只有单夹具）`);
