/**
 * _r107_dogfood.mjs — 轮 107 · R107-C1 自用验用（只读探针，FAIL 计数机读）。
 *
 * 验用回路：真入口 = 根 package.json 的 `review:repro:verify` / `review:debt:coverage`，
 * 以及 `node scripts/review/repro-test.mjs --verify`（CodeLens 自己的复检入口）。
 * 判据：销账后闭环归零 + 护栏仍在（反向探针：无据空 catch 仍判 still-red）。
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const cli = path.join(root, 'scripts', 'review', 'repro-test.mjs');
const debtCli = path.join(root, 'scripts', 'review', 'gate-debt.mjs');
const manifestPath = path.join(root, 'docs', 'review', 'repro', 'manifest.json');

const lines = [];
let fails = 0;
function check(ok, label, reading) {
  if (!ok) fails += 1;
  lines.push(`${ok ? 'PASS' : 'FAIL'} ${label} — ${reading}`);
}

const run = (args) =>
  spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 120_000, env: { ...process.env, CODELENS_REPO_ROOT: root } });

// ① 真 manifest --verify：闭环归零（exit 0 / counts 全 0）
const v = run([cli, '--verify', '--json']);
let vOut = {};
try {
  vOut = JSON.parse(v.stdout);
} catch {
  vOut = {};
}
const c = vOut.counts || {};
check(
  v.status === 0 && c.entries === 0 && c.stillRed === 0 && c.fixed === 0 && c.error === 0,
  '--verify 闭环归零（exit 0 · 无待确认 fixed）',
  `exit=${v.status} entries=${c.entries} stillRed=${c.stillRed} fixed=${c.fixed} error=${c.error}`,
);

// ② manifest 销账留痕：entries 空、closed 5 条、每条带 closedIn/reason
const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
const closedOk =
  Array.isArray(m.entries) &&
  m.entries.length === 0 &&
  Array.isArray(m.closed) &&
  m.closed.length === 5 &&
  m.closed.every((x) => typeof x.slug === 'string' && String(x.reason || '').includes('R106-C1') && x.closedIn === 'R107-C1');
check(closedOk, '销账留痕（entries 0 / closed 5 · 每条 rationale + closedIn）', `entries=${m.entries?.length} closed=${m.closed?.length}`);

// ③ 生成快照 counts 未被改写（判据塔式三态：历史读数与当前读数各记各的）
const snap = m.counts || {};
const after = m.countsAfterClose || {};
check(
  snap.selected === 5 && snap.notRun === 5 && after.entries === 0,
  '生成快照口径未被改写（counts 5/5 保留 · 销账读数落 countsAfterClose）',
  `selected=${snap.selected} notRun=${snap.notRun} after.entries=${after.entries}`,
);

// ④ gate-debt --coverage：stale 3 → 0（R105-C2 症状清除）
const cov = run([debtCli, '--coverage', '--json']);
let covOut = {};
try {
  covOut = JSON.parse(cov.stdout);
} catch {
  covOut = {};
}
const t = covOut.totals || {};
check(cov.status === 0 && t.staleManifestKeys === 0, '--coverage stale 归零（R105-C2 症状清除）', `exit=${cov.status} stale=${t.staleManifestKeys}`);

// ⑤ 反向探针：无据空 catch 写进临时 manifest → 仍判 still-red（exit 0 = 复现成立，非恒绿）
const dir = mkdtempSync(path.join(tmpdir(), 'codelens-r107-dogfood-'));
const bare = path.join(dir, 'bare.ts');
writeFileSync(bare, 'export function f(): number {\n  try { return 1; } catch {\n  }\n  return 0;\n}\n');
const mf = path.join(dir, 'manifest.json');
writeFileSync(
  mf,
  JSON.stringify({
    schema: 'codelens-repro-manifest/v1',
    entries: [{ slug: 'probe-bare', spec: { schema: 'codelens-repro/v1', rule: 'L2Q-empty-catch', file: bare, line: 2, symbol: 'f', kind: 'rule-hit' } }],
  }),
);
const probe = run([cli, '--verify', '--manifest', mf, '--json']);
let probeOut = {};
try {
  probeOut = JSON.parse(probe.stdout);
} catch {
  probeOut = {};
}
check(
  probe.status === 0 && probeOut.counts?.stillRed === 1,
  '反向探针：无据空 catch 仍判 still-red（红线未被这刀抹平）',
  `exit=${probe.status} stillRed=${probeOut.counts?.stillRed}`,
);

// ⑥ 反向探针 2：有据静默的空 catch 写进临时 manifest → fixed（口径仍认 R101-C1）
const silenced = path.join(dir, 'silenced.ts');
writeFileSync(silenced, 'export function f(): number {\n  try { return 1; } catch {\n    /* 连接已关闭，忽略 */\n  }\n  return 0;\n}\n');
const mf2 = path.join(dir, 'manifest2.json');
writeFileSync(
  mf2,
  JSON.stringify({
    schema: 'codelens-repro-manifest/v1',
    entries: [{ slug: 'probe-silenced', spec: { schema: 'codelens-repro/v1', rule: 'L2Q-empty-catch', file: silenced, line: 2, symbol: 'f', kind: 'rule-hit' } }],
  }),
);
const probe2 = run([cli, '--verify', '--manifest', mf2, '--json']);
let probe2Out = {};
try {
  probe2Out = JSON.parse(probe2.stdout);
} catch {
  probe2Out = {};
}
check(
  probe2.status === 1 && probe2Out.counts?.fixed === 1,
  '反向探针 2：有据空 catch 判 fixed（exit 1 待确认，口径不变）',
  `exit=${probe2.status} fixed=${probe2Out.counts?.fixed}`,
);

// ⑦ 只读：验用未改 manifest（--verify 幂等）
const before = readFileSync(manifestPath, 'utf8');
run([cli, '--verify']);
check(readFileSync(manifestPath, 'utf8') === before, '--verify 只读（manifest 逐字节不变）', `bytes=${before.length}`);

lines.push(`FAIL=${fails}/${lines.length}`);
console.log(lines.join('\n'));
process.exit(fails === 0 ? 0 : 1);
