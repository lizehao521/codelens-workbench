/**
 * 轮 111 · 自用验用（R111-C1）：gate-debt --check 覆盖度全量口径自检真跑一遍。
 * 经 CLI 入口真实触发 checkDebtCoverageSelf（非只跑单测），痕迹落 docs/review/round111-dogfood.txt。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(ROOT, 'scripts', 'review', 'gate-debt.mjs');
const lib = path.join(ROOT, 'scripts', 'review', 'lib', 'gate-debt.mjs');
const ledgerPath = path.join(ROOT, 'docs', 'review', 'gate-debt.json');
const manifestPath = path.join(ROOT, 'docs', 'review', 'repro', 'manifest.json');
const run = (args) => spawnSync(process.execPath, [cli, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 });

const before = { ledger: readFileSync(ledgerPath, 'utf8'), manifest: readFileSync(manifestPath, 'utf8') };
const check = run(['--check']);
const covJson = run(['--coverage', '--json']);
const { checkDebtCoverageSelf, buildDebtCoverage } = await import(pathToFileURL(lib).href);

const modBad = (d, m) => {
  const r = buildDebtCoverage(d, m);
  return { ...r, coverage: { ...r.coverage, totals: { ...r.coverage.totals, allRatio: 1 } } };
};
const goodSelf = checkDebtCoverageSelf();
const badSelf = checkDebtCoverageSelf(modBad);
const badAll = checkDebtCoverageSelf((d, m) => ({ ok: false, coverage: buildDebtCoverage(d, m).coverage }));

const rows = [];
const add = (name, ok, detail) => rows.push({ name, ok: !!ok, detail });
add('CLI --check exit 0', check.status === 0, `exit=${check.status}`);
add('--check 输出点名全量口径自检与 allRatio', check.stdout.includes('全量口径自检') && check.stdout.includes('allRatio'), check.stdout.trim());
add('真实现 checkDebtCoverageSelf() → problems=[]', goodSelf.length === 0, `problems=${goodSelf.length}`);
add('反向探针：allRatio 硬编码 1 → 判红', badSelf.length > 0, badSelf[0] || 'none');
add('反向探针：ok=false → 判红', badAll.length > 0, `problems=${badAll.length}`);
const cov = JSON.parse(covJson.stdout).totals;
add('--coverage 全量读数与自检夹具口径一致（真仓 allRatio=0）', cov.allItems > 0 && cov.allRatio === 0, `allItems=${cov.allItems} allRatio=${cov.allRatio} ratio=${cov.ratio}`);
add('只读：台账逐字节不变', readFileSync(ledgerPath, 'utf8') === before.ledger, 'unchanged');
add('只读：manifest 逐字节不变', readFileSync(manifestPath, 'utf8') === before.manifest, 'unchanged');

const failed = rows.filter((r) => !r.ok);
const text = [
  '# 轮 111 · R111-C1 自用验用（gate-debt --check 覆盖度自检）',
  '# 命令：node scripts/review/gate-debt.mjs --check / --coverage --json（cwd=仓库根）',
  '',
  ...rows.map((r) => `[${r.ok ? 'PASS' : 'FAIL'}] ${r.name} — ${r.detail}`),
  '',
  `FAIL=${failed.length}/${rows.length}`,
  '',
].join('\n');
writeFileSync(path.join(ROOT, 'docs', 'review', 'round111-dogfood.txt'), text);
console.log(text);
process.exitCode = failed.length === 0 ? 0 : 1;
