/**
 * 轮 110 · 自用验用（R110-C1）：`gate-debt --coverage` 全量口径真跑一遍 + 只读/幂等/回归读数。
 * 痕迹：docs/review/round110-dogfood.txt
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(ROOT, 'scripts', 'review', 'gate-debt.mjs');
const ledgerPath = path.join(ROOT, 'docs', 'review', 'gate-debt.json');
const manifestPath = path.join(ROOT, 'docs', 'review', 'repro', 'manifest.json');

const run = (args) =>
  spawnSync(process.execPath, [cli, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 });

const before = { ledger: readFileSync(ledgerPath, 'utf8'), manifest: readFileSync(manifestPath, 'utf8') };

const text = run(['--coverage']);
const json1 = run(['--coverage', '--json']);
const json2 = run(['--coverage', '--json']);
const check = run(['--check']);

const out = JSON.parse(json1.stdout);
const t = out.totals;
const ledger = JSON.parse(before.ledger);
const items = ledger.items || [];
const blocking = items.filter((i) => i.blocking).length;
const nonBlocking = items.filter((i) => !i.blocking).length;

const rows = [];
const check_ = (name, ok, detail) => {
  rows.push({ name, ok: !!ok, detail });
};
check_('CLI --coverage exit 0', text.status === 0, `exit=${text.status}`);
check_('CLI --json exit 0', json1.status === 0, `exit=${json1.status}`);
check_('文本含「全量口径」', text.stdout.includes('全量口径'), text.stdout.split('\n')[2].slice(0, 120));
check_('全量口径分母 = 台账全部未结回归', t.allItems === items.length, `allItems=${t.allItems} items=${items.length}`);
check_('allItems = blocking + 非阻断', t.allItems === blocking + nonBlocking, `${blocking}+${nonBlocking}`);
check_('allCovered + allUncovered = allItems', t.allCovered + t.allUncovered === t.allItems, `${t.allCovered}+${t.allUncovered}`);
check_('allUnsupported + allCoverable = allItems', t.allUnsupported + t.allCoverable === t.allItems, `${t.allUnsupported}+${t.allCoverable}`);
check_('旧口径不动：ratio 在 blocking=0 时仍 1', blocking === 0 ? t.ratio === 1 : true, `blocking=${blocking} ratio=${t.ratio}`);
check_('新口径如实报裸奔：allRatio < 1（76 条无判据）', t.allRatio < 1, `allRatio=${t.allRatio}`);
check_('nonBlockingUncovered 条数 = allUncovered - uncovered', out.nonBlockingUncovered.length === t.allUncovered - t.uncovered, `${out.nonBlockingUncovered.length} = ${t.allUncovered} - ${t.uncovered}`);
check_('幂等：二跑 totals 相同', JSON.stringify(JSON.parse(json2.stdout).totals) === JSON.stringify(t), 'totals equal');
check_('只读：台账逐字节不变', readFileSync(ledgerPath, 'utf8') === before.ledger, 'unchanged');
check_('只读：manifest 逐字节不变', readFileSync(manifestPath, 'utf8') === before.manifest, 'unchanged');
check_('--check 自检仍 exit 0', check.status === 0, check.stdout.trim().slice(0, 80));

const failed = rows.filter((r) => !r.ok);
const lines = [
  `# 轮 110 · R110-C1 自用验用（gate-debt --coverage 全量口径）`,
  `# 命令：node scripts/review/gate-debt.mjs --coverage [--json] / --check（cwd=仓库根）`,
  '',
  ...rows.map((r) => `[${r.ok ? 'PASS' : 'FAIL'}] ${r.name} — ${r.detail}`),
  '',
  `FAIL=${failed.length}/${rows.length}`,
  '',
  '--- --coverage 文本输出 ---',
  text.stdout.trim(),
];
mkdirSync(path.join(ROOT, 'docs', 'review'), { recursive: true });
writeFileSync(path.join(ROOT, 'docs', 'review', 'round110-dogfood.txt'), lines.join('\n') + '\n');
console.log(`FAIL=${failed.length}/${rows.length}`);
for (const r of failed) console.log(`  FAIL ${r.name} — ${r.detail}`);
