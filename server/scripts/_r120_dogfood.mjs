import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'reanchor-baseline.mjs');
const lines = [];
const run = (args, cwd) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', timeout: 120000 });
const log = (s) => { lines.push(s); console.log(s); };

let pass = true;

// ① 真实仓库入口：dry-run 体检（真实 baseline，不写盘）
const dry = run([], ROOT);
log(`① node scripts/reanchor-baseline.mjs（仓库根，dry-run） exit=${dry.status}`);
log(`   ${dry.stdout.split('\n')[0]}`);
if (dry.status !== 0) pass = false;

// ② 真实仓库 --check（预期 exit 1：既有 missing 阻塞，本轮不重锚真实基线）
const chk = run(['--check'], ROOT);
const missingLine = chk.stdout.split('\n').find((l) => l.includes('missing'));
log(`② node scripts/reanchor-baseline.mjs --check（仓库根） exit=${chk.status}  ${missingLine?.trim() ?? ''}`);
log(`   新提示行: ${(chk.stdout + chk.stderr).split('\n').find((l) => l.includes('--apply-drop-missing'))?.trim() ?? '(无)'}`);

// ③ 夹具：missing 阻塞 → --apply 拒绝 → --apply-drop-missing 解除 → --check 转绿
const dir = mkdtempSync(path.join(tmpdir(), 'codelens-r120-dogfood-'));
try {
  mkdirSync(path.join(dir, 'server', 'tests'), { recursive: true });
  writeFileSync(path.join(dir, 'server', 'tests', 'live.test.ts'), 'export const a = 1;\n', 'utf8');
  const bp = path.join(dir, '.self-upgrade', 'baseline.json');
  mkdirSync(path.dirname(bp), { recursive: true });
  writeFileSync(bp, JSON.stringify({
    createdAt: '2026-01-01T00:00:00.000Z', allowed: ['src/x.ts'], judge: 'tests/live.test.ts',
    allowedHashes: { 'src/x.ts': 'deadbeef' }, protected: { 'tests/gone.test.ts': 'f'.repeat(64) }, preexistingDirty: [],
  }, null, 2), 'utf8');

  const a1 = run(['--apply', '--reason=自用验用', `--root=${dir}`], dir);
  log(`③-a 夹具 --apply（missing 存在） exit=${a1.status}  ${a1.stderr.trim().slice(0, 90)}`);
  if (a1.status !== 1) pass = false;

  const a2 = run(['--apply-drop-missing', '--reason=自用验用：废弃脚本裁撤', `--root=${dir}`], dir);
  log(`③-b 夹具 --apply-drop-missing exit=${a2.status}  ${a2.stdout.split('\n').find((l) => l.includes('已落盘'))?.trim() ?? ''}`);
  if (a2.status !== 0) pass = false;

  const a3 = run(['--check', `--root=${dir}`], dir);
  log(`③-c 夹具 --check（drop 之后） exit=${a3.status}`);
  if (a3.status !== 0) pass = false;

  const audit = readFileSync(path.join(dir, '.self-upgrade', 'baseline-audit.jsonl'), 'utf8').trim().split('\n')[0];
  const j = JSON.parse(audit);
  log(`③-d 审计行 missingDelta=${j.magnitude?.missingDelta} anomaly=${j.anomaly} reason=${j.reason}`);
  if (j.magnitude?.missingDelta !== 1) pass = false;
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// ④ 自证仍绿（gate-self-tests 的入口）
const st = run(['--self-test'], ROOT);
log(`④ node scripts/reanchor-baseline.mjs --self-test exit=${st.status}  ${st.stdout.trim()}`);
if (st.status !== 0) pass = false;

log(`\npass=${pass}`);
lines.push(`pass=${pass}`);
writeFileSync(path.join(ROOT, 'docs', 'review', 'round120-dogfood.txt'), lines.join('\n') + '\n', 'utf8');
process.exit(pass ? 0 : 1);
