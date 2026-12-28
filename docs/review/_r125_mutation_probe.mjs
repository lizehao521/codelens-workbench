/**
 * 破坏夹具（R125-C1）：证明新增的 6 条判据真的能红 —— 否则它们是装饰不是判据（§18.1）。
 *
 * 三个变异体（都作用在 scripts/check-file-size.mjs 上，跑完即还原）：
 *   M1 把「缺 --reason 就拒绝」的闸门删掉（回到改前行为）→ ① ② ⑤ 必须红；
 *   M2 保留拒绝，但把 reason 判空放宽（只查 `--reason=` 存在与否，不 trim）→ ⑤ 必须红；
 *   M3 保留 reason 强制，但删掉审计写入 → ④ 必须红。
 *
 * 用法：node docs/review/_r125_mutation_probe.mjs   （cwd=仓库根）
 * 退出码：0 = 3/3 KILLED；2 = 有变异体存活（判据洞）。
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const GATE = join(ROOT, 'scripts', 'check-file-size.mjs');
const BACKUP = join(ROOT, 'codelens-run', 'backups', '_r125_mutation_gate_original.mjs');
const TEST = 'tests/file-size-tighten-reason.test.ts';

const original = readFileSync(GATE, 'utf8');
mkdirSync(dirname(BACKUP), { recursive: true });
copyFileSync(GATE, BACKUP);

const mutants = [
  {
    name: 'M1 删掉「缺 --reason 就拒绝」的闸门',
    find: '  if (!reason) {',
    replace: '  if (false) {',
  },
  {
    name: 'M2 reason 判空放宽（只查参数存在，不 trim）',
    find: "const reason = (reasonArg ? reasonArg.slice('--reason='.length) : '').trim();",
    replace: "const reason = reasonArg ? reasonArg.slice('--reason='.length) : '';",
  },
  {
    name: 'M3 删掉审计行写入',
    find: "  writeFileSync(AUDIT, `${JSON.stringify(audit)}\\n`, { flag: 'a' });",
    replace: '  void AUDIT;',
  },
];

const results = [];
try {
  for (const m of mutants) {
    if (!original.includes(m.find)) {
      results.push({ name: m.name, verdict: 'ERROR', detail: '变异点未命中（脚本已改）' });
      continue;
    }
    writeFileSync(GATE, original.replace(m.find, m.replace), 'utf8');
    const r = spawnSync(
      process.execPath,
      ['node_modules/vitest/vitest.mjs', 'run', TEST],
      { cwd: join(ROOT, 'server'), encoding: 'utf8', timeout: 300000 },
    );
    const failed = /(\d+) failed/.exec(r.stdout ?? '');
    const killed = r.status !== 0;
    results.push({
      name: m.name,
      verdict: killed ? 'KILLED' : 'SURVIVED',
      detail: `exit ${r.status}${failed ? ` / ${failed[1]} failed` : ''}`,
    });
    writeFileSync(GATE, original, 'utf8');
  }
} finally {
  writeFileSync(GATE, original, 'utf8');
}

let out = '';
for (const r of results) out += `${r.verdict.padEnd(9)} ${r.name} —— ${r.detail}\n`;
const killedCount = results.filter((r) => r.verdict === 'KILLED').length;
out += `\n判据有效性：${killedCount}/${results.length} KILLED\n`;
process.stdout.write(out);
process.exit(killedCount === results.length ? 0 : 2);
