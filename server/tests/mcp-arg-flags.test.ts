/**
 * R129-C1 判据：MCP 路径纪律不得把 CLI flag / URL 当相对路径解析。
 *
 * 缺陷：resolveServerEntryPaths 对 args 一律 path.resolve(cwd, arg)，
 * 于是 `--stdio` 被改写成 `<cwd>/--stdio`，spawn 时子进程收到错误参数。
 */
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { resolveServerEntryPaths } from '../src/services/mcp/mcp-path-discipline.js';

const CWD = process.platform === 'win32' ? 'C:/repo/server' : '/repo/server';

describe('R129-C1 args 里的 flag / URL 不被误当路径解析', () => {
  it('--stdio 等 flag 原样保留', () => {
    const resolved = resolveServerEntryPaths(
      { command: 'node', args: ['--stdio', 'mcp-servers/x.cjs'], env: {} },
      CWD,
    );
    expect(resolved.args[0]).toBe('--stdio');
    expect(resolved.args[1]).toBe(path.resolve(CWD, 'mcp-servers/x.cjs'));
  });

  it('短 flag 与 = 形式 flag 均原样保留', () => {
    const resolved = resolveServerEntryPaths(
      { command: 'node', args: ['-y', '--config=x.json', 'mcp-servers/x.cjs'], env: {} },
      CWD,
    );
    expect(resolved.args[0]).toBe('-y');
    expect(resolved.args[1]).toBe('--config=x.json');
    expect(resolved.args[2]).toBe(path.resolve(CWD, 'mcp-servers/x.cjs'));
  });

  it('URL 实参不被拼成文件路径，裸文件名仍按 cwd 解析', () => {
    const resolved = resolveServerEntryPaths(
      { command: 'node', args: ['https://x/y', 'x.cjs'], env: {} },
      CWD,
    );
    expect(resolved.args[0]).toBe('https://x/y');
    expect(resolved.args[1]).toBe(path.resolve(CWD, 'x.cjs'));
  });
});
