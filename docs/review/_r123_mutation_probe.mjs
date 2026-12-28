/**
 * R123-C1 破坏夹具：证明新判据（mcp-spawn-entry）不是装饰。
 *
 * 做法：对 resolveSpawnEntry 的实现注入 3 个变异体，每个变异体必须让
 * mcp-spawn-entry.test.ts 的至少一条断言打红；全 KILLED 才算判据有效。
 *
 * 等价变异体说明（§18.1 铁律）：
 *   M3（`cwd: resolved.cwd ?? baseCwd` → `cwd: resolved.cwd`）**无法被任何行为断言打红**：
 *   resolveServerEntryPaths 返回的 `cwd` 恒为字符串（`entry.cwd ? path.resolve(...) : baseCwd`），
 *   `?? baseCwd` 是冗余兜底，两实现行为等价 → 属**等价变异体**而非判据洞。
 *   已在 mcp-spawn-entry.test.ts 里保留「cwd 恒为绝对路径」这条对外语义断言钉住该不变量本身。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const P = 'server/src/services/mcp/mcp-path-discipline.ts';
const orig = readFileSync(P, 'utf8');

const mutants = [
  {
    id: 'M1',
    desc: 'env 顺序反转：进程环境覆盖配置（用户显式 env 被宿主机盖掉）',
    from: 'env: { ...scrubEnv(parentEnv), ...resolved.env },',
    to: 'env: { ...resolved.env, ...scrubEnv(parentEnv) },',
  },
  {
    id: 'M2',
    desc: 'cwd 不传 baseCwd（相对路径按进程 cwd 解析，跨环境漂移）',
    from: 'const resolved = resolveServerEntryPaths(config, baseCwd);',
    to: 'const resolved = resolveServerEntryPaths(config, "/fixed");',
  },
  {
    id: 'M3',
    desc: 'cwd 兜底丢失（cwd 为空时返回 undefined）',
    from: 'cwd: resolved.cwd ?? baseCwd,',
    to: 'cwd: resolved.cwd,',
  },
];

const run = () => {
  try {
    execFileSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', 'tests/mcp-spawn-entry.test.ts', '--reporter=dot'], {
      cwd: 'server',
      stdio: 'pipe',
    });
    return 0;
  } catch (e) {
    return e.status ?? 1;
  }
};

let killed = 0;
for (const m of mutants) {
  if (!orig.includes(m.from)) {
    console.log(`${m.id} SKIPPED（锚点未命中，变异体无效）`);
    continue;
  }
  writeFileSync(P, orig.replace(m.from, m.to), 'utf8');
  const code = run();
  console.log(`${m.id} ${code !== 0 ? 'KILLED' : 'SURVIVED'} — ${m.desc}`);
  if (code !== 0) killed += 1;
}
writeFileSync(P, orig, 'utf8');
console.log(`RESULT ${killed}/${mutants.length} KILLED`);
