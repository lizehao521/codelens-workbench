/**
 * 轮 105 · R105-C1 自用验用（dogfood）：CodeLens 自己跑 `--history`，
 * 确认它读到的那本账 vs git 跟踪集合是同一本（不是两套读数）。
 *
 * 跑法：node scripts/_r105_dogfood.mjs（cwd=仓库根）
 * 痕迹：docs/review/round105-dogfood.txt
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 脚本在 server/scripts/ → 仓库根是它的上两级（不依赖 cwd）。
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const historyRel = 'docs/review/gate-debt-history';
const historyAbs = path.join(root, historyRel);
const cli = path.join(root, 'scripts', 'review', 'gate-debt.mjs');
const lines = [];
let fails = 0;
const check = (name, ok, detail) => {
  if (!ok) fails += 1;
  lines.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const run = (args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
const tracked = () =>
  execFileSync('git', ['ls-files', historyRel], { cwd: root, encoding: 'utf8' })
    .split('\n').map((s) => s.trim()).filter((f) => f.endsWith('.json'));

// 1) 本机读数：--history 数到的份数
const h = run(['--history', '--json']);
const hist = JSON.parse(h.stdout || '{}');
check('--history exit 0', h.status === 0, `status=${h.status}`);
check('--history count ≥ 4', (hist.count || 0) >= 4, `count=${hist.count}`);

// 2) 自用核心断言：读到的份数 = git 跟踪的份数（账本两侧一致）
const tr = tracked();
check('count == git ls-files 份数', hist.count === tr.length, `history=${hist.count} tracked=${tr.length}`);

// 3) 未跟踪快照 = 0（本机盘上不多出「只有我有」的快照）
const onDisk = readdirSync(historyAbs).filter((f) => f.endsWith('.json'));
const extra = onDisk.filter((f) => !tr.includes(`${historyRel}/${f}`));
check('未跟踪快照 = 0', extra.length === 0, extra.length ? extra.join(',') : 'none');

// 4) 反向探针：拷一份历史目录、删掉两份 → --history 份数必须真的掉下来（不是恒真读数）
const tmp = mkdtempSync(path.join(tmpdir(), 'r105-dogfood-'));
cpSync(historyAbs, tmp, { recursive: true });
const before = run(['--history', '--history-dir', tmp, '--json']);
const beforeCount = JSON.parse(before.stdout || '{}').count;
rmSync(path.join(tmp, onDisk[0]));
rmSync(path.join(tmp, onDisk[1]));
const after = run(['--history', '--history-dir', tmp, '--json']);
const afterCount = JSON.parse(after.stdout || '{}').count;
check(
  '反向探针：删 2 份 → count −2',
  before.status === 0 && after.status === 0 && beforeCount - afterCount === 2,
  `${beforeCount} → ${afterCount}`,
);
rmSync(tmp, { recursive: true, force: true });

// 5) 台账侧无回归：--reconcile 与本轮 gate 读数仍一致（本轮不是改台账口径）
const probe = path.join(tmpdir(), 'r105-reconcile-probe.json');
writeFileSync(probe, readFileSync(path.join(root, 'docs', 'review', 'round105-gate-probe.json'), 'utf8'));
const rec = run(['--reconcile', '--report', probe]);
check('--reconcile exit 0（0/0/0/0）', rec.status === 0, (rec.stdout || '').split('\n')[0]);

lines.push(`FAIL=${fails}/6`);
const out = lines.join('\n');
writeFileSync(path.join(root, 'docs', 'review', 'round105-dogfood.txt'), `${out}\n`);
console.log(out);
process.exit(fails === 0 ? 0 : 1);
