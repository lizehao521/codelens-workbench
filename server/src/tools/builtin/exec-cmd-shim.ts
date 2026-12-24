/**
 * 白名单 .cmd/.bat 的窄启动路径（C1·Act）：Windows 上 npm/npx 是批处理垫片，
 * `shell:false` 无法直接启动。优先改走垫片旁边的 *-cli.js（仍旧不经 shell）；
 * 找不到时才退回 `cmd /d /s /c`，且参数含 cmd 元字符直接拒绝。
 */
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { absolutePathSegments } from './exec-path.js';

/** cmd 元字符：出现即拒绝（否则 "/c" 行可被注入）。 */
const CMD_META = /["%&|<>^()\r\n]/;

export function resolveCmdShim(command: string, source: NodeJS.ProcessEnv = process.env): string | null {
  if (process.platform !== 'win32') return null;
  for (const dir of absolutePathSegments(source.PATH ?? source.Path ?? '')) {
    for (const ext of ['.cmd', '.bat']) {
      const candidate = path.join(dir, command + ext);
      try {
        if (statSync(candidate).isFile()) return candidate;
      } catch {
        // 不存在/无权限：继续找
      }
    }
  }
  return null;
}

/**
 * 垫片 → 真实入口：npm/npx 的 .cmd 只是 `node <dir>/node_modules/npm/bin/*-cli.js` 的包装。
 * 直接跑那段 JS 可以继续遵守「不经 shell」，也避开 cmd 的引号/编码坑。
 */
function cliEntryFor(shim: string): string | null {
  const base = path.basename(shim).replace(/\.(cmd|bat)$/i, '').toLowerCase();
  if (base !== 'npm' && base !== 'npx') return null;
  const candidate = path.join(path.dirname(shim), 'node_modules', 'npm', 'bin', `${base}-cli.js`);
  return existsSync(candidate) ? candidate : null;
}

export function execSpawnSpec(
  execPath: string,
  args: string[],
): { file: string; args: string[] } | { error: string } {
  if (!/\.(cmd|bat)$/i.test(execPath)) return { file: execPath, args };
  const cli = cliEntryFor(execPath);
  if (cli) return { file: process.execPath, args: [cli, ...args] };
  const bad = args.find((arg) => CMD_META.test(arg));
  if (bad !== undefined) return { error: `参数含 cmd 元字符，拒绝经 cmd 启动：${bad.slice(0, 40)}` };
  // /d 跳过 AutoRun，/s 让 cmd 只剥外层引号——这是 Windows 上最稳的「路径含空格」形态。
  const inner = [`"${execPath}"`, ...args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg))].join(' ');
  return { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', `"${inner}"`] };
}
