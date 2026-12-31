#!/usr/bin/env node
/**
 * CodeLens 启动环境自动设置（幂等，只补缺失，不覆盖已有配置）。
 *
 * `run.sh start` / `codelens start` 启动前调用，处理本机环境阻塞项：
 *   1. npm / npx 缺失（精简便携 Node 只有 node.exe）→ 在 PATH 前置目录写入薄 shim，
 *      把 `npm run <script>` / `npm test` / `npx <bin>` 转发到当前项目的本地 node_modules；
 *      若真 npm 后来装上了 → 自动撤下我们的 shim（让贤），不遮蔽真命令；
 *   2. git 仓库是 shallow clone（最早 tag 取不到父提交）→ 尝试 `git fetch --unshallow`；
 *   3. symlink 测试失败残留的 `fs-list-symlink-*` 目录/链接 → 清理（避免下次 EEXIST）。
 *
 * 规则：全部尽力而为，任何一步失败只打印警告，不阻断启动；作为 CLI 运行时退出码恒为 0。
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHIM_SRC = path.join(ROOT, 'scripts', 'lib', 'pm-shim.mjs');
const SHIM_JS = path.join(os.homedir(), '.codelens', 'bin', 'codelens-pm-shim.mjs');
const BIN_DIR = path.join(os.homedir(), 'bin');

/** 读文件内容（不存在返回 null），用于 write-if-changed。 */
function readIfExists(file) {
  try { return readFileSync(file, 'utf8'); } catch { return null; }
}

function writeIfChanged(file, content) {
  if (readIfExists(file) === content) return false;
  writeFileSync(file, content, 'utf8');
  try { chmodSync(file, 0o755); } catch { /* Windows 忽略 */ }
  return true;
}

/** 查找命令：返回所有命中路径（Windows 用 where，POSIX 用 which）。 */
function locate(name) {
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [name], { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) return [];
  return String(r.stdout ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

function isOurShim(file) {
  const content = readIfExists(file) ?? '';
  return content.includes('codelens-pm-shim') || content.includes('codelens-pm-shim.mjs');
}

/** 真命令 = 在 PATH 上找到、且不是我们 BIN_DIR 里的文件。 */
function hasRealCmd(name) {
  return locate(name).some((p) => path.dirname(path.resolve(p)).toLowerCase() !== path.resolve(BIN_DIR).toLowerCase());
}

function shimWrapperBody(name) {
  return process.platform === 'win32'
    ? `@echo off\r\nnode "${SHIM_JS}" ${name} %*\r\n`
    : `#!/bin/sh\nexec node "${SHIM_JS}" ${name} "$@"\n`;
}

function cliStubBody(name) {
  return [
    "const { spawnSync } = require('node:child_process');",
    "const path = require('node:path');",
    "const os = require('node:os');",
    `const r = spawnSync(process.execPath, [path.join(os.homedir(), '.codelens', 'bin', 'codelens-pm-shim.mjs'), ${JSON.stringify(name)}, ...process.argv.slice(2)], { stdio: 'inherit' });`,
    'process.exit(r.status ?? 1);',
    '',
  ].join('\n');
}

function removeOurFiles(files) {
  const removed = [];
  for (const f of files) {
    if (existsSync(f) && isOurShim(f)) { rmSync(f, { force: true }); removed.push(f); }
  }
  return removed;
}

/**
 * 安装 / 刷新 / 撤下 npm-npx shim。返回动作说明数组（空 = 无需变化）。
 */
export function ensureNpmShims() {
  const actions = [];
  const names = ['npm', 'npx'];
  const wrapperFiles = (name) => (process.platform === 'win32' ? [`${name}.cmd`, name] : [name]).map((f) => path.join(BIN_DIR, f));

  // 逐个命令决定：有真身就撤下该名字的 shim（不让 PATH 遮蔽真命令）；缺的才保留 shim。
  const missing = [];
  for (const name of names) {
    if (hasRealCmd(name)) {
      const removed = removeOurFiles(wrapperFiles(name));
      if (removed.length) actions.push(`检测到真 ${name}，已撤下其 shim`);
    } else {
      missing.push(name);
    }
  }
  if (missing.length === 0) return actions;

  const source = readFileSync(SHIM_SRC, 'utf8');
  mkdirSync(path.dirname(SHIM_JS), { recursive: true });
  mkdirSync(BIN_DIR, { recursive: true });
  if (writeIfChanged(SHIM_JS, source)) actions.push('shim 主体已写入 ~/.codelens/bin');

  const cliDir = path.join(BIN_DIR, 'node_modules', 'npm', 'bin');
  mkdirSync(cliDir, { recursive: true });
  for (const name of missing) {
    if (writeIfChanged(path.join(BIN_DIR, process.platform === 'win32' ? `${name}.cmd` : name), shimWrapperBody(name))) {
      actions.push(`${name} 包装已写入 ~/bin`);
    }
    if (writeIfChanged(path.join(cliDir, `${name}-cli.js`), cliStubBody(name))) actions.push(`${name}-cli.js 兼容入口已写入`);
  }
  return actions;
}

/** shallow clone → 尝试 unshallow（幂等；非 shallow 直接返回 false）。 */
export function ensureUnshallow() {
  const isRepo = spawnSync('git', ['-C', ROOT, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8', windowsHide: true });
  if (isRepo.status !== 0) return false;
  const shallow = spawnSync('git', ['-C', ROOT, 'rev-parse', '--is-shallow-repository'], { encoding: 'utf8', windowsHide: true });
  if (String(shallow.stdout ?? '').trim() !== 'true') return false;
  const r = spawnSync('git', ['-C', ROOT, 'fetch', '--unshallow', 'origin'], { encoding: 'utf8', windowsHide: true, timeout: 180_000 });
  if (r.status !== 0) {
    console.warn('[env-autosetup] git unshallow 失败（不影响启动）：', String(r.stderr ?? '').trim().split('\n')[0]);
  }
  return true;
}

/** 清理 symlink 测试失败残留的 `fs-list-symlink-*`。 */
export function cleanSymlinkTestLeftovers() {
  const removed = [];
  for (const dir of [ROOT, path.join(ROOT, 'server')]) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      if (!name.startsWith('fs-list-symlink-')) continue;
      const p = path.join(dir, name);
      try {
        const st = lstatSync(p);
        rmSync(p, { recursive: st.isDirectory(), force: true });
        removed.push(path.relative(ROOT, p));
      } catch { /* 清理失败不阻断 */ }
    }
  }
  return removed;
}

export function runEnvAutosetup() {
  const actions = [];
  actions.push(...ensureNpmShims());
  if (ensureUnshallow()) actions.push('git 已 unshallow');
  const cleaned = cleanSymlinkTestLeftovers();
  if (cleaned.length) actions.push(`清理残留 ${cleaned.join(', ')}`);
  if (actions.length) console.log(`[env-autosetup] ${actions.join('；')}`);
  return actions;
}

function isMainModule() {
  if (!process.argv[1]) return false;
  const a = path.resolve(process.argv[1]);
  const b = fileURLToPath(import.meta.url);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

if (isMainModule()) {
  try { runEnvAutosetup(); } catch (err) { console.warn('[env-autosetup] 失败（不影响启动）：', err instanceof Error ? err.message : err); }
  process.exit(0);
}
