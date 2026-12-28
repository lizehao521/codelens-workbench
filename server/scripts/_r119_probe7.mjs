/**
 * R119 探针 7：B-3 守卫「缺闸」证据汇总 —— 用于变更单 R119-C1 的诊断段。
 *
 * 逐条打印事实（都是只读、可复跑），供记录引用。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const git = (args) => {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (e) {
    return `(git 失败: ${e.status})`;
  }
};

console.log('=== R119 诊断：B-3 守卫（.self-upgrade/ 暂存区排除）缺闸证据 ===');

console.log('\n[F1] 守卫脚本受跟踪？');
console.log('  scripts/check-self-upgrade-staged.mjs =>', git(['ls-files', 'scripts/check-self-upgrade-staged.mjs']) || '(未跟踪)');

console.log('\n[F2] hook 转发存在？');
const hook = join(ROOT, '.githooks', 'pre-commit');
console.log('  .githooks/pre-commit 存在:', existsSync(hook), '| 转发守卫:', readFileSync(hook, 'utf8').includes('check-self-upgrade-staged.mjs'));
console.log('  .githooks/pre-commit 受跟踪 =>', git(['ls-files', '.githooks/pre-commit']) || '(未跟踪)');

console.log('\n[F3] git 是否把 hook 接上（本机实测）？');
const hp = git(['config', '--get', 'core.hooksPath']);
console.log('  core.hooksPath =>', hp === '' ? '(未设置)' : hp || '(未设置)');
console.log('  .git/hooks/pre-commit 存在:', existsSync(join(ROOT, '.git', 'hooks', 'pre-commit')));

console.log('\n[F4] CI 是否跑这道闸？');
const ci = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
console.log('  ci.yml 含 "check:self-upgrade-staged":', ci.includes('check:self-upgrade-staged'));
console.log('  ci.yml 含 "check-self-upgrade-staged":', ci.includes('check-self-upgrade-staged'));
const nightly = readFileSync(join(ROOT, '.github', 'workflows', 'nightly.yml'), 'utf8');
console.log('  nightly.yml 含该守卫:', nightly.includes('check-self-upgrade-staged'));

console.log('\n[F5] 该守卫有测试覆盖？');
const tests = git(['grep', '-rl', 'self-upgrade-staged', '--', 'server/tests']).trim();
console.log('  server/tests 命中 =>', tests || '(0 命中 → 无测试覆盖)');

console.log('\n[F6] 根 package.json 里有入口（npm run check:self-upgrade-staged）但无人调？');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
console.log('  root scripts["check:self-upgrade-staged"] =>', pkg.scripts['check:self-upgrade-staged'] ?? '(无)');
console.log('  ci.yml 引用该 npm 脚本 =>', ci.includes('check:self-upgrade-staged'));

console.log('\n[F7] 事故目录现状（.self-upgrade/ 已入库的文件数）');
const tracked = git(['ls-files', '.self-upgrade']).split('\n').filter(Boolean);
console.log('  .self-upgrade 受跟踪文件数 =>', tracked.length);
console.log('  说明：R9-RC-C1 事故目录已被跟踪（历史遗留），守卫的作用是「拦住新增暂存」。');
