/**
 * 破坏夹具（R126-C1）：证明本轮 2 条判据真能红 —— 否则它们是装饰不是判据（§18.1）。
 *
 * 两个变异体（都作用在 docs/review/_r124_dogfood.mjs 上，跑完即还原）：
 *   M1 把 [3] 步的 `--reason=` 删掉（回到裸调 `--tighten`，即 R125-C2 的原样）
 *      → ①（源码契约面）与 ②（实跑面）必须红；
 *   M2 把 [3] 步改成「带 reason 但故意让它失败」的等价写法：
 *      reason 传空串（`--reason=`）→ 实跑面 ② 必须红（闸拒绝 → pass=false）。
 *
 * 用法：node docs/review/_r126_mutation_probe.mjs   （cwd=仓库根）
 * 退出码：0 = 2/2 KILLED；2 = 有变异体存活（判据洞）。
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PROBE = join(ROOT, 'docs', 'review', '_r124_dogfood.mjs');
const BACKUP = join(ROOT, 'codelens-run', 'backups', '_r126_mutation_probe_original.mjs');
const TEST = 'tests/r124-probe-tighten-reason.test.ts';

const original = readFileSync(PROBE, 'utf8');
mkdirSync(dirname(BACKUP), { recursive: true });
copyFileSync(PROBE, BACKUP);

const REASON_BODY = 'R126 探针契约对齐：夹具 ceiling 400 → 实测 351';
const TARGET_LINE = `const r3 = run(['--tighten', '--reason=${REASON_BODY}', '--root=' + dir], dir);`;

const mutants = [
  {
    name: 'M1 删掉 [3] 步的 --reason=（回到裸调 --tighten）',
    find: TARGET_LINE,
    replace: "const r3 = run(['--tighten', '--root=' + dir], dir);",
  },
  {
    name: 'M2 --reason= 传空串（闸会拒绝）',
    find: TARGET_LINE,
    replace: "const r3 = run(['--tighten', '--reason=', '--root=' + dir], dir);",
  },
];

const results = [];
try {
  for (const m of mutants) {
    if (!original.includes(m.find)) {
      results.push({ name: m.name, verdict: 'ERROR', detail: '变异点未命中（探针已改）' });
      continue;
    }
    writeFileSync(PROBE, original.replace(m.find, m.replace), 'utf8');
    const r = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', TEST], {
      cwd: join(ROOT, 'server'),
      encoding: 'utf8',
      timeout: 300000,
    });
    const failed = /(\d+) failed/.exec(r.stdout ?? '');
    const killed = r.status !== 0;
    results.push({
      name: m.name,
      verdict: killed ? 'KILLED' : 'SURVIVED',
      detail: `exit ${r.status}${failed ? ` / ${failed[1]} failed` : ''}`,
    });
    writeFileSync(PROBE, original, 'utf8');
  }
} finally {
  writeFileSync(PROBE, original, 'utf8');
}

let out = '';
for (const r of results) out += `${r.verdict.padEnd(9)} ${r.name} —— ${r.detail}\n`;
const killedCount = results.filter((r) => r.verdict === 'KILLED').length;
out += `\n判据有效性：${killedCount}/${results.length} KILLED\n`;
process.stdout.write(out);
process.exit(killedCount === results.length ? 0 : 2);
