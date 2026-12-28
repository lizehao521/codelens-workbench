/**
 * 轮 112 诊断探针：找「自检/闸门的覆盖面缺口」与「新口径无闸门」两类候选。
 * 纯只读：只读源码文本 + 跑 --check，不写盘。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const read = (p) => readFileSync(resolve(ROOT, p), 'utf8');

// 1) gate-debt --check 的覆盖面：lib 6 个导出，哪些有行为探针？
const cli = read('scripts/review/gate-debt.mjs');
const exp = ['buildGateDebt', 'compareDebt', 'reconcileDebt', 'buildDebtCoverage', 'buildDebtHistory', 'checkDebtCoverageSelf'];
console.log('== 1) --check 里每个导出的用法 ==');
for (const name of exp) {
  const n = (cli.match(new RegExp(name.replace(/[$]/g, ''), 'g')) || []).length;
  const inTypeofOnly = new RegExp(`${name}[^\\n]*\\n?[^\\n]*typeof`).test(cli);
  console.log(`  ${name.padEnd(22)} 出现 ${String(n).padStart(2)} 次`);
}

// 2) --check 输出是否提到 compare / reconcile / history 的行为
const r = spawnSync(process.execPath, [resolve(ROOT, 'scripts/review/gate-debt.mjs'), '--check'], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
console.log('\n== 2) --check 输出 ==');
console.log('  exit', r.status);
for (const k of ['allRatio', '全量口径', 'compareDebt', 'reconcileDebt', 'buildDebtHistory', '对账', '历史']) {
  console.log(`  提到 ${k.padEnd(18)} = ${r.stdout.includes(k)}`);
}

// 3) 谁消费 allRatio / allCoverableRatio（除 lib/cli/tests/docs）？
function walk(dir, acc = []) {
  for (const e of readdirSync(resolve(ROOT, dir), { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist', 'build'].includes(e.name)) continue;
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) { walk(rel, acc); continue; }
    if (/\.(ts|tsx|mjs|js|json)$/.test(e.name)) acc.push(rel);
  }
  return acc;
}
const files = [...walk('scripts'), ...walk('server/scripts'), ...walk('.github'), ...walk('server/src'), ...walk('client/src')];
console.log('\n== 3) allRatio / allCoverableRatio 消费方（脚本/CI/源码） ==');
let hits = 0;
for (const f of files) {
  let t;
  try { t = read(f); } catch { continue; }
  if (t.includes('allRatio') || t.includes('allCoverableRatio')) { console.log(`  ${f}`); hits++; }
}
if (!hits) console.log('  （无）');

// 4) gate-debt 相关闸门在 CI / package.json 的接线
console.log('\n== 4) gate-debt 在 CI / package.json 的接线 ==');
for (const f of ['.github/workflows', 'server/package.json', 'package.json']) {
  let t;
  try {
    const s = statSync(resolve(ROOT, f));
    if (s.isDirectory()) {
      for (const n of readdirSync(resolve(ROOT, f))) {
        const tt = read(`${f}/${n}`);
        if (tt.includes('gate-debt')) console.log(`  ${f}/${n} 提到 gate-debt`);
      }
    } else {
      const tt = read(f);
      console.log(`  ${f}: gate-debt=${tt.includes('gate-debt')}  --check=${tt.includes('gate-debt.mjs --check')}`);
    }
  } catch { console.log(`  ${f}: 不存在`); }
}
