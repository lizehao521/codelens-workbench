/**
 * 破坏夹具：证明 mcp-path-discipline 的判据确实能被改坏打红
 * （§18.1「每条判据必须能被破坏夹具打红，否则不是判据，是装饰」）。
 *
 * 做法：把 mcp-path-discipline.ts 的解析逻辑逐条替换成「不解析 / 一律解析」的版本，
 * 逐条跑 vitest，期望每条都变红；跑完恢复原文件。
 *
 * 已知等价变异体（不计入判据洞）：
 *   `path.isAbsolute(arg) ? arg : path.resolve(cwd, arg)` → `path.resolve(cwd, arg)`
 *   在 Node 里 path.resolve(cwd, absPath) === absPath（绝对路径的第二参数会重置前缀），
 *   两个实现行为完全等价 → 这条变异体**无法**被任何行为断言区分，属等价变异体。
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const SRC = 'server/src/services/mcp/mcp-path-discipline.ts';
const VITEST = 'server/node_modules/vitest/vitest.mjs';

const MUTATIONS = [
  { id: 'M1-no-args-resolve', from: 'const args = entry.args.map((arg) => (path.isAbsolute(arg) ? arg : path.resolve(cwd, arg)));', to: 'const args = entry.args;' },
  { id: 'M3-no-env-resolve', from: 'env[key] = path.isAbsolute(value) || !isPathLike(value) ? value : path.resolve(cwd, value);', to: 'env[key] = value;' },
  { id: 'M4-env-resolve-all', from: '!isPathLike(value)', to: 'false' },
  { id: 'M5-ignore-entry-cwd', from: 'const cwd = entry.cwd ? path.resolve(baseCwd, entry.cwd) : baseCwd;', to: 'const cwd = baseCwd;' },
];

const original = fs.readFileSync(SRC, 'utf8');
const results = [];
try {
  for (const m of MUTATIONS) {
    if (!original.includes(m.from)) {
      results.push({ id: m.id, killed: false, note: '锚点未命中（夹具漂移）' });
      continue;
    }
    fs.writeFileSync(SRC, original.replace(m.from, m.to), 'utf8');
    let exit = 0;
    try {
      execFileSync(process.execPath, [VITEST, 'run', '--root', 'server', 'tests/mcp-path-discipline.test.ts', '--reporter=dot'], { stdio: 'pipe' });
    } catch (err) {
      exit = err.status ?? 1;
    }
    results.push({ id: m.id, killed: exit !== 0, exit });
  }
} finally {
  fs.writeFileSync(SRC, original, 'utf8');
}

const killed = results.filter((r) => r.killed).length;
console.log(JSON.stringify({ total: results.length, killed, survived: results.filter((r) => !r.killed) }, null, 2));
console.log(killed === results.length ? `PASS ${killed}/${results.length} KILLED` : `FAIL ${killed}/${results.length}`);
process.exit(killed === results.length ? 0 : 1);
