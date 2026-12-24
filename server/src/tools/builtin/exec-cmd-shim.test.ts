/**
 * 判据（C1·Act）：.cmd 垫片优先改走同级 *-cli.js（仍旧不经 shell）；
 * 找不到入口才退回 cmd /c，且参数含 cmd 元字符时拒绝。普通可执行文件原样透传。
 */
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { execSpawnSpec, resolveCmdShim } from './exec-cmd-shim.js';

describe('exec 的 .cmd 垫片启动', () => {
  it('本机 npm.cmd → 改走 node + npm-cli.js，不经 shell', () => {
    const shim = resolveCmdShim('npm');
    if (!shim) return; // 非 Windows 或 PATH 无 npm：该分支不适用
    const spec = execSpawnSpec(shim, ['--version']);
    if ('error' in spec) throw new Error(spec.error);
    expect(path.basename(spec.file).toLowerCase()).toContain('node');
    expect(spec.args[0]!.replace(/\\/g, '/')).toContain('node_modules/npm/bin/npm-cli.js');
    expect(spec.args.slice(1)).toEqual(['--version']);
  });

  it('找不到同级 CLI 时退回 cmd /d /s /c 并加引号', () => {
    const spec = execSpawnSpec('C:\\nowhere\\npm.cmd', ['run', 'build']);
    if ('error' in spec) throw new Error(spec.error);
    expect(spec.file.toLowerCase()).toContain('cmd');
    expect(spec.args.slice(0, 3)).toEqual(['/d', '/s', '/c']);
    expect(spec.args[3]).toContain('"C:\\nowhere\\npm.cmd"');
  });

  it('退回 cmd 时参数含元字符 → 拒绝', () => {
    const spec = execSpawnSpec('C:\\nowhere\\npx.cmd', ['install', 'x&calc']);
    expect('error' in spec).toBe(true);
  });

  it('普通可执行文件原样透传', () => {
    const spec = execSpawnSpec('C:\\Windows\\System32\\git.exe', ['status']);
    if ('error' in spec) throw new Error(spec.error);
    expect(spec.args).toEqual(['status']);
  });
});
