import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { resolveServerEntryPaths } from '../src/services/mcp/mcp-path-discipline.js';

const CWD = process.platform === 'win32' ? 'C:/repo/server' : '/repo/server';

describe('MCP 路径纪律：相对路径必须相对 cwd 解析，绝对路径原样', () => {
  it('args 里的相对路径解析成绝对路径（跨环境漂移的根因）', () => {
    const resolved = resolveServerEntryPaths(
      { command: 'node', args: ['mcp-servers/codelens-knowledge-mcp.cjs'], env: {} },
      CWD,
    );
    expect(resolved.args[0]).toBe(path.resolve(CWD, 'mcp-servers/codelens-knowledge-mcp.cjs'));
  });

  it('args 里的绝对路径保持不变（不重复拼接）', () => {
    const abs = path.resolve(CWD, 'mcp-servers/x.cjs');
    const resolved = resolveServerEntryPaths({ command: 'node', args: [abs], env: {} }, CWD);
    expect(resolved.args[0]).toBe(abs);
  });

  it('绝对路径不因 cwd 不同而被改写（跨环境幂等）', () => {
    // 语义：绝对路径与本进程 cwd 无关。cwd 换成别的根，结果必须仍是同一个 abs。
    // 注：这条**不能**打红「一律 path.resolve(cwd, arg)」的变异体 —— 在 Node 里
    // path.resolve(cwd, absPath) === absPath，两个实现行为等价（等价变异体）。
    // 保留此断言是为了钉住「换环境不漂移」这条对外语义本身。
    const abs = path.resolve(CWD, 'mcp-servers/x.cjs');
    const other = process.platform === 'win32' ? 'D:/elsewhere' : '/elsewhere';
    const resolved = resolveServerEntryPaths({ command: 'node', args: [abs], env: {} }, other);
    expect(resolved.args[0]).toBe(abs);
  });

  it('env 里的相对路径同样按 cwd 解析（KB_FILE 漂移同因）', () => {
    const resolved = resolveServerEntryPaths(
      { command: 'node', args: [], env: { KB_FILE: 'data/knowledge-base.json' } },
      CWD,
    );
    expect(resolved.env.KB_FILE).toBe(path.resolve(CWD, 'data/knowledge-base.json'));
  });

  it('非路径型 env 值不被误改（URL / 开关 / 数字）', () => {
    const resolved = resolveServerEntryPaths(
      { command: 'node', args: [], env: { LOG_LEVEL: 'debug', PORT: '3000' } },
      CWD,
    );
    expect(resolved.env.LOG_LEVEL).toBe('debug');
    expect(resolved.env.PORT).toBe('3000');
  });

  it('显式 cwd 优先于进程 cwd（配置声明了就用它）', () => {
    const resolved = resolveServerEntryPaths(
      { command: 'node', args: ['x.cjs'], env: {}, cwd: '/other/root' },
      CWD,
    );
    expect(resolved.args[0]).toBe(path.resolve('/other/root', 'x.cjs'));
    expect(resolved.cwd).toBe(path.resolve('/other/root'));
  });
});
