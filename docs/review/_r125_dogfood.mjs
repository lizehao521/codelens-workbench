/**
 * 自用验用（R125-C1 / 来源 R124-C3）：真跑 4 条真实入口，验证「--tighten 必须带 --reason + 留审计」。
 * 全部在临时夹具里跑，不碰真实 scripts/file-size-baseline.json（R124-C1 的教训：验用环境 ≠ 真实仓库）。
 *
 * 用法：node docs/review/_r125_dogfood.mjs   （cwd=仓库根）
 * 痕迹：docs/review/round125-dogfood.txt（本脚本 stdout 另存）
 * 退出码：0 = 4/4 通过。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const GATE = join(ROOT, 'scripts', 'check-file-size.mjs');
const REAL_BASELINE = join(ROOT, 'scripts', 'file-size-baseline.json');

function makeFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'codelens-r125-dogfood-'));
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  mkdirSync(join(dir, 'server', 'src'), { recursive: true });
  const big = Array.from({ length: 400 }, (_, i) => `export const v${i} = ${i};`).join('\n') + '\n';
  writeFileSync(join(dir, 'server', 'src', 'big.ts'), big, 'utf8');
  const mid = Array.from({ length: 350 }, (_, i) => `export const m${i} = ${i};`).join('\n') + '\n';
  writeFileSync(join(dir, 'server', 'src', 'mid.ts'), mid, 'utf8');
  writeFileSync(
    join(dir, 'scripts', 'file-size-baseline.json'),
    `${JSON.stringify(
      {
        limit: 300,
        entries: [
          { file: 'server/src/big.ts', ceiling: big.split('\n').length },
          { file: 'server/src/mid.ts', ceiling: 400 },
        ],
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  return dir;
}

const run = (args, cwd) => spawnSync(process.execPath, [GATE, ...args], { cwd, encoding: 'utf8', timeout: 120000 });

const probes = [];
const realBefore = readFileSync(REAL_BASELINE, 'utf8');

// [1] 只读体检：不传 --tighten → 不需要 --reason，行为不变
{
  const dir = makeFixture();
  const r = run(['--root=' + dir], dir);
  probes.push({
    id: '[1] 只读体检（不传 --tighten，不传 --reason）',
    exit: r.status,
    readout: (r.stdout.split('\n')[0] ?? '').trim(),
    ok: r.status === 0 && r.stdout.includes('存量豁免 2 件'),
  });
  rmSync(dir, { recursive: true, force: true });
}

// [2] --tighten 无 --reason → 拒绝（exit 1），夹具清单字节不变
{
  const dir = makeFixture();
  const before = readFileSync(join(dir, 'scripts', 'file-size-baseline.json'), 'utf8');
  const r = run(['--tighten', '--root=' + dir], dir);
  const after = readFileSync(join(dir, 'scripts', 'file-size-baseline.json'), 'utf8');
  probes.push({
    id: '[2] --tighten 无 --reason → 拒绝',
    exit: r.status,
    readout: (r.stderr.split('\n')[0] ?? '').trim(),
    ok: r.status === 1 && before === after,
  });
  rmSync(dir, { recursive: true, force: true });
}

// [3] --tighten --reason= → 下调 + 落盘 + 备份 + 审计行
{
  const dir = makeFixture();
  const r = run(['--tighten', '--reason=验用：mid.ts 已缩到 350 行，尺子可下调', '--root=' + dir], dir);
  const auditPath = join(dir, 'scripts', 'file-size-audit.jsonl');
  const audit = existsSync(auditPath) ? JSON.parse(readFileSync(auditPath, 'utf8').trim().split('\n')[0]) : null;
  probes.push({
    id: '[3] --tighten --reason= → 下调 + 备份 + 审计',
    exit: r.status,
    readout: `lowered=${audit?.magnitude?.lowered} attribution=${audit?.attribution} backup=${existsSync(audit?.backupPath ?? '')}`,
    ok: r.status === 0 && audit?.magnitude?.lowered === 1 && audit?.attribution === 'human' && existsSync(audit?.backupPath ?? ''),
  });
  rmSync(dir, { recursive: true, force: true });
}

// [4] --tighten --reason=纯空白 → 拒绝（防空理由绕过）
{
  const dir = makeFixture();
  const before = readFileSync(join(dir, 'scripts', 'file-size-baseline.json'), 'utf8');
  const r = run(['--tighten', '--reason=   ', '--root=' + dir], dir);
  const after = readFileSync(join(dir, 'scripts', 'file-size-baseline.json'), 'utf8');
  probes.push({
    id: '[4] --tighten --reason=纯空白 → 拒绝',
    exit: r.status,
    readout: 'exit ' + r.status,
    ok: r.status === 1 && before === after,
  });
  rmSync(dir, { recursive: true, force: true });
}

// 真实基准未被碰（R124-C1 的教训）
const realAfter = readFileSync(REAL_BASELINE, 'utf8');
const realUntouched = realBefore === realAfter;
if (!realUntouched) probes.push({ id: '[X] 真实清单被改写', exit: -1, readout: 'FAIL', ok: false });

let out = '自用验用 · R125-C1 · --tighten 必须带 --reason + 留审计\n';
for (const p of probes) out += `  ${p.ok ? 'PASS' : 'FAIL'} ${p.id}｜exit ${p.exit}｜${p.readout}\n`;
out += `  真实清单字节不变：${realUntouched}\n`;
out += `  判据：${probes.filter((p) => p.ok).length}/${probes.length} 通过\n`;

writeFileSync(join(ROOT, 'docs', 'review', 'round125-dogfood.txt'), out, 'utf8');
process.stdout.write(out);
process.exit(probes.every((p) => p.ok) ? 0 : 2);
