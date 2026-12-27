/**
 * R93-C1 自用验用（dogfood）：CodeLens 自己跑一遍这道新闸 + 反向探针。
 *
 * 判据层（vitest）绿只是「跑在测试里」；本脚本走的是**真实入口**：
 *  1. 闸本体正跑 `node scripts/check-file-size.mjs` → 必须 exit 0；
 *  2. 判据正跑 `vitest run tests/file-size-ratchet-exempt-growth.test.ts` → 必须 exit 0；
 *  3. 反向探针：把尺子改大（加一条豁免）→ 判据必须 exit 非 0（证明闸能红不是永真）；
 *  4. 还原。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASELINE = join(ROOT, 'scripts', 'file-size-baseline.json');
const TEST = 'tests/file-size-ratchet-exempt-growth.test.ts';
const original = readFileSync(BASELINE, 'utf8');

const run = (cmd, args, cwd) => {
  try {
    const out = execFileSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
};

const report = {};

// 1. 闸本体正跑
{
  const r = run('node', ['scripts/check-file-size.mjs'], ROOT);
  report.gate = { code: r.code, head: r.out.split('\n').slice(0, 3) };
}

// 2. 判据正跑
{
  const r = run('node', ['node_modules/vitest/vitest.mjs', 'run', TEST], join(ROOT, 'server'));
  report.criterion_green = { code: r.code, tail: r.out.split('\n').filter((l) => l.includes('Tests')).slice(0, 2) };
}

// 3. 反向探针：改大尺子 → 判据必须红
{
  const forged = JSON.parse(original);
  forged.entries.push({ file: 'server/src/services/agent/agent-loop.service.ts', ceiling: 2000 });
  writeFileSync(BASELINE, `${JSON.stringify(forged, null, 2)}\n`, 'utf8');
  const r = run('node', ['node_modules/vitest/vitest.mjs', 'run', TEST], join(ROOT, 'server'));
  report.criterion_red_probe = {
    code: r.code,
    failed: r.out.split('\n').filter((l) => l.includes('×')).slice(0, 4),
  };
}

// 4. 还原 + 复验
writeFileSync(BASELINE, original, 'utf8');
{
  const r = run('node', ['node_modules/vitest/vitest.mjs', 'run', TEST], join(ROOT, 'server'));
  report.restored_green = { code: r.code };
}

const ok =
  report.gate.code === 0 &&
  report.criterion_green.code === 0 &&
  report.criterion_red_probe.code !== 0 &&
  report.restored_green.code === 0;

console.log(JSON.stringify(report, null, 1));
console.log(ok ? '[DOGFOOD PASS] 闸能绿也能红（反向探针证明非永真）' : '[DOGFOOD FAIL]');
process.exit(ok ? 0 : 1);
