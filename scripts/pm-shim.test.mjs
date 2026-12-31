#!/usr/bin/env node
/**
 * pm-shim.test.mjs — scripts/lib/pm-shim.mjs 冒烟断言（node --test scripts/pm-shim.test.mjs）。
 *
 * 覆盖：npm run <script> 转发 / 缺脚本非零退出 / npx --version / npx 本地 bin 转发 /
 * npx 前导标志不误传（-y 归 npx 自己）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SHIM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'lib', 'pm-shim.mjs');

function withDir(fn) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'pm-shim-'));
  try { return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const runShim = (args, cwd) => spawnSync(process.execPath, [SHIM, ...args], { cwd, encoding: 'utf8' });

test('npm run <script> 转发脚本并透传退出码', () => {
  withDir((dir) => {
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { ok: 'node -e "process.exit(0)"' } }));
    const r = runShim(['npm', 'run', 'ok'], dir);
    assert.equal(r.status, 0);
  });
});

test('npm run 未声明脚本 → 非零退出并点名', () => {
  withDir((dir) => {
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: {} }));
    const r = runShim(['npm', 'run', 'nope'], dir);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /nope/);
  });
});

test('npm --version / npx --version 输出可识别的 shim 版本', () => {
  const r1 = runShim(['npm', '--version'], process.cwd());
  const r2 = runShim(['npx', '--version'], process.cwd());
  assert.equal(r1.status, 0);
  assert.equal(r2.status, 0);
  assert.match(r1.stdout.trim(), /codelens-shim/);
});

test('npx 转发本地 node_modules/.bin 且前导标志不误传给目标命令', () => {
  withDir((dir) => {
    const binDir = path.join(dir, 'node_modules', '.bin');
    mkdirSync(binDir, { recursive: true });
    const echoJs = path.join(dir, 'echo-args.js');
    writeFileSync(echoJs, 'process.stdout.write(JSON.stringify(process.argv.slice(2)));');
    const isWin = process.platform === 'win32';
    if (isWin) writeFileSync(path.join(binDir, 'echoargs.cmd'), `@echo off\r\nnode "${echoJs}" %*\r\n`);
    else writeFileSync(path.join(binDir, 'echoargs'), `#!/bin/sh\nexec node "${echoJs}" "$@"\n`, { mode: 0o755 });
    const r = runShim(['npx', '-y', 'echoargs', '--flag', 'v'], dir);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), ['--flag', 'v']);
  });
});

test('npx 找不到本地 bin → 非零退出，不联网', () => {
  withDir((dir) => {
    const r = runShim(['npx', 'nonexistent-tool-xyz'], dir);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /未找到/);
  });
});
