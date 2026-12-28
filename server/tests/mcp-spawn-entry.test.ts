/**
 * R123-C1 判据：spawn 入口的完整形态（解析 + scrub 合并）必须与 R122-C1 接线等价。
 *
 * 缺陷背景：R122-C1 在 `mcp-manager.service.ts` 里接线路径纪律，文件 357 → 362 行，
 * 撞破行数棘轮闸（上限 358）→ 闸红。修法是「零行为变化的等价搬运」：
 * 把「解析 + 合并 scrubEnv」这段机械样板收进 mcp-path-discipline.ts，
 * 管理器里只剩一次调用。本文件钉死搬运前后的对外等价性。
 *
 * 判据两条口径（缺一条就是假绿）：
 *   1. 等价：`resolveSpawnEntry` 的结果 === 旧接线写法 `{ ...scrubEnv(process.env), ...resolveServerEntryPaths(config).env }`；
 *   2. 顺序：配置值必须覆盖进程环境（配置优先），否则「用户显式设的 env 被宿主机盖掉」。
 */
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { resolveSpawnEntry, resolveServerEntryPaths } from '../src/services/mcp/mcp-path-discipline.js';

const CWD = process.platform === 'win32' ? 'C:/repo/server' : '/repo/server';
const OTHER = process.platform === 'win32' ? 'D:/elsewhere' : '/elsewhere';

/** 与 mcp-manager 内 scrubEnv 的语义一致：去掉敏感键，保留白名单键。 */
const scrub = (env: NodeJS.ProcessEnv): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue;
    if (/(^|[_-])(key|token|secret|password|auth|credential)([_-]|$)/i.test(k)) continue;
    out[k] = v;
  }
  return out;
};

describe('R123-C1 spawn 入口等价性（零行为变化搬运）', () => {
  it('等价：resolveSpawnEntry === 旧接线写法（args 相对路径解析）', () => {
    const config = { command: 'node', args: ['mcp-servers/x.cjs'], env: { KB_FILE: 'data/kb.json' } };
    const got = resolveSpawnEntry(config, scrub, {}, CWD);
    const legacy = {
      ...resolveServerEntryPaths(config, CWD),
      env: { ...scrub({}), ...resolveServerEntryPaths(config, CWD).env },
    };
    expect(got.args).toEqual(legacy.args);
    expect(got.env).toEqual(legacy.env);
    expect(got.cwd).toBe(legacy.cwd ?? CWD);
  });

  it('配置 env 覆盖进程环境（顺序不许反）', () => {
    const config = { command: 'node', args: [], env: { KB_FILE: 'data/kb.json' } };
    const got = resolveSpawnEntry(config, scrub, { KB_FILE: 'C:/host/kb.json' }, CWD);
    expect(got.env.KB_FILE).toBe(path.resolve(CWD, 'data/kb.json'));
  });

  it('进程环境里的敏感键不被继承（scrub 仍然生效）', () => {
    const config = { command: 'node', args: [], env: {} };
    const got = resolveSpawnEntry(config, scrub, { OPENAI_API_KEY: 'sk-x', PATH: '/usr/bin' }, CWD);
    expect(got.env.OPENAI_API_KEY).toBeUndefined();
    expect(got.env.PATH).toBe('/usr/bin');
  });

  it('非路径型 env 值不被误改（开关 / 数字 / URL）', () => {
    const config = { command: 'node', args: [], env: { LOG_LEVEL: 'debug', PORT: '3000', ENDPOINT: 'https://x/y' } };
    const got = resolveSpawnEntry(config, scrub, {}, CWD);
    expect(got.env.LOG_LEVEL).toBe('debug');
    expect(got.env.PORT).toBe('3000');
    expect(got.env.ENDPOINT).toBe('https://x/y');
  });

  it('换 baseCwd 时相对路径随 cwd 解析（跨环境不漂移）', () => {
    const config = { command: 'node', args: ['mcp-servers/x.cjs'], env: {} };
    expect(resolveSpawnEntry(config, scrub, {}, CWD).args[0]).toBe(path.resolve(CWD, 'mcp-servers/x.cjs'));
    expect(resolveSpawnEntry(config, scrub, {}, OTHER).args[0]).toBe(path.resolve(OTHER, 'mcp-servers/x.cjs'));
  });

  it('cwd 恒为绝对路径（显式缺省时兜底到 baseCwd，绝不返回 undefined）', () => {
    const config = { command: 'node', args: ['x.cjs'], env: {} };
    expect(resolveSpawnEntry(config, scrub, {}, CWD).cwd).toBe(CWD);
    expect(path.isAbsolute(resolveSpawnEntry(config, scrub, {}, CWD).cwd)).toBe(true);
    const withCwd = { command: 'node', args: [], env: {}, cwd: 'sub' };
    expect(path.isAbsolute(resolveSpawnEntry(withCwd, scrub, {}, CWD).cwd)).toBe(true);
  });

  it('不修改入参（配置对象不被就地改写）', () => {
    const config = { command: 'node', args: ['mcp-servers/x.cjs'], env: { KB_FILE: 'data/kb.json' } };
    const snapshot = JSON.stringify(config);
    resolveSpawnEntry(config, scrub, { HOME: '/home' }, CWD);
    expect(JSON.stringify(config)).toBe(snapshot);
  });

  it('管理器里仍是「接线」而非「重写」：接线点存在且只有一处', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/services/mcp/mcp-manager.service.ts', import.meta.url), 'utf8');
    expect(src).toContain('resolveSpawnEntry');
    expect(src).toContain('./mcp-path-discipline.js');
    // 解析函数本身不再被管理器直接调用：接线收在一处，避免两套解析路径并存
    expect(src.includes('resolveServerEntryPaths(')).toBe(false);
  });
});
