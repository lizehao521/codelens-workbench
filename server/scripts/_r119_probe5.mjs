/**
 * R119 探针 5：B-3 守卫（.self-upgrade/ 暂存区排除）的实际生效状态诊断。
 *
 * 三条链路逐一实测：
 *   L1  守卫脚本存在且可跑（绿/红两种形态）
 *   L2  pre-commit hook 存在且转发到守卫
 *   L3  git 配置是否真的把 hook 接上（core.hooksPath 或 .git/hooks/pre-commit）
 *
 * L3 断 = 前两层形同虚设（闸门存在但不执行）。只读诊断，不改任何东西。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');

function git(args, cwd = ROOT) {
  try {
    return { ok: true, out: execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() };
  } catch (e) {
    return { ok: false, out: `${e.stdout ?? ''}${e.stderr ?? ''}`.trim() };
  }
}

console.log('== L1 守卫脚本 ==');
const guard = join(ROOT, 'scripts', 'check-self-upgrade-staged.mjs');
console.log('脚本存在:', existsSync(guard));
console.log('受跟踪:', git(['ls-files', 'scripts/check-self-upgrade-staged.mjs']).out || '(未跟踪)');

console.log('\n== L2 pre-commit hook ==');
const hook = join(ROOT, '.githooks', 'pre-commit');
console.log('hook 存在:', existsSync(hook));
console.log('hook 内容:'); console.log(readFileSync(hook, 'utf8').trim());
console.log('hook 转发守卫:', readFileSync(hook, 'utf8').includes('check-self-upgrade-staged.mjs'));

console.log('\n== L3 hook 是否真的被 git 接上 ==');
const hp = git(['config', '--get', 'core.hooksPath']);
console.log('core.hooksPath =', hp.ok ? JSON.stringify(hp.out) : '(未设置 → 用默认 .git/hooks)');
const gitDir = git(['rev-parse', '--git-dir']);
const defaultHook = join(ROOT, gitDir.out, 'hooks', 'pre-commit');
console.log('默认 hook 路径:', defaultHook);
console.log('默认 hook 存在:', existsSync(defaultHook));
if (existsSync(defaultHook)) {
  console.log('默认 hook 内容前 400 字:', readFileSync(defaultHook, 'utf8').slice(0, 400));
}
console.log('effectiveHooksDir =', hp.ok && hp.out ? hp.out : `${gitDir.out}/hooks`);
const effectiveHook = hp.ok && hp.out
  ? (hp.out.startsWith('/') ? join(hp.out, 'pre-commit') : join(ROOT, hp.out, 'pre-commit'))
  : defaultHook;
console.log('生效 hook 路径:', effectiveHook);
console.log('生效 hook 存在:', existsSync(effectiveHook));
if (existsSync(effectiveHook)) {
  const st = statSync(effectiveHook);
  console.log('生效 hook 可执行位:', (st.mode & 0o111) !== 0);
  console.log('生效 hook 含守卫转发:', readFileSync(effectiveHook, 'utf8').includes('check-self-upgrade-staged'));
}

console.log('\n== 结论 ==');
const wired = existsSync(effectiveHook) && readFileSync(effectiveHook, 'utf8').includes('check-self-upgrade-staged');
console.log(wired ? 'B-3 守卫：已生效' : 'B-3 守卫：**未生效**（hook 没接上 → 暂存 .self-upgrade/ 不会被拦）');
