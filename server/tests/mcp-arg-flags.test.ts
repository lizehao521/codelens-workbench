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

describe('R130-C3 非 http 的 URI scheme 同样不被拼成路径', () => {
  it('node: / mailto: / data: / urn: / file: 原样保留', () => {
    const args = ['node:fs', 'mailto:a@b', 'data:text/plain,hi', 'urn:isbn:0451450523', 'file:///tmp/x.json', 'x.cjs'];
    const resolved = resolveServerEntryPaths({ command: 'node', args, env: {} }, CWD);
    expect(resolved.args.slice(0, 5)).toEqual(args.slice(0, 5));
    expect(resolved.args[5]).toBe(path.resolve(CWD, 'x.cjs'));
  });

  it('env 侧同一口径：scheme 值不当路径，含分隔符的裸路径仍解析', () => {
    const resolved = resolveServerEntryPaths(
      { command: 'node', args: [], env: { A: 'node:fs', B: 'urn:x', C: 'data/db.json', D: 'https://x/y' } },
      CWD,
    );
    expect(resolved.env.A).toBe('node:fs');
    expect(resolved.env.B).toBe('urn:x');
    expect(resolved.env.C).toBe(path.resolve(CWD, 'data/db.json'));
    expect(resolved.env.D).toBe('https://x/y');
  });
});

describe('R130-C4 args 边界与 --flag=<值> 契约', () => {
  it('空串 / 单个 - / -- 原样保留，./rel 归一', () => {
    const resolved = resolveServerEntryPaths({ command: 'node', args: ['', '-', '--', './rel'], env: {} }, CWD);
    expect(resolved.args[0]).toBe('');
    expect(resolved.args[1]).toBe('-');
    expect(resolved.args[2]).toBe('--');
    expect(resolved.args[3]).toBe(path.resolve(CWD, './rel'));
  });

  it('../x 与 ./rel 归一为绝对路径', () => {
    const resolved = resolveServerEntryPaths({ command: 'node', args: ['../x', './rel'], env: {} }, CWD);
    expect(resolved.args[0]).toBe(path.resolve(CWD, '../x'));
    expect(resolved.args[1]).toBe(path.resolve(CWD, './rel'));
  });

  it('--flag=<路径> 右侧按 cwd 归一；裸值与非路径值原样保留', () => {
    const resolved = resolveServerEntryPaths(
      {
        command: 'node',
        args: ['--path=./x', '--root=../r', '--config=x.json', '--mode=production', '--url=https://x/y', '--empty='],
        env: {},
      },
      CWD,
    );
    expect(resolved.args[0]).toBe(`--path=${path.resolve(CWD, './x')}`);
    expect(resolved.args[1]).toBe(`--root=${path.resolve(CWD, '../r')}`);
    expect(resolved.args[2]).toBe('--config=x.json');
    expect(resolved.args[3]).toBe('--mode=production');
    expect(resolved.args[4]).toBe('--url=https://x/y');
    expect(resolved.args[5]).toBe('--empty=');
  });

  it('R131-C1：--flag=<值> 只认显式相对路径前缀（./ ../ .\\ ..\\），其余斜杠值原样保留', () => {
    const args = ['--accept=text/html', '--header=X-A/B', '--path=sub/x', '--date=2026/12/31', '--path=./x', '--cfg=..\\y'];
    const resolved = resolveServerEntryPaths({ command: 'node', args, env: {} }, CWD);
    expect(resolved.args.slice(0, 4)).toEqual(args.slice(0, 4));
    expect(resolved.args[4]).toBe(`--path=${path.resolve(CWD, './x')}`);
    expect(resolved.args[5]).toBe(`--cfg=${path.resolve(CWD, '..\\y')}`);
  });

  it('显式 cwd 下：路径按显式 cwd 解析，flag 原样保留', () => {
    const explicit = path.resolve(CWD, 'sub');
    const resolved = resolveServerEntryPaths(
      { command: 'node', args: ['--stdio', '--path=./x', 'x.cjs'], env: {}, cwd: 'sub' },
      CWD,
    );
    expect(resolved.cwd).toBe(explicit);
    expect(resolved.args[0]).toBe('--stdio');
    expect(resolved.args[1]).toBe(`--path=${path.resolve(explicit, './x')}`);
    expect(resolved.args[2]).toBe(path.resolve(explicit, 'x.cjs'));
  });
});
