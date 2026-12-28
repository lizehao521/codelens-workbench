/**
 * R119 反向探针：证明判据不是恒真的。
 *
 * 做法（只在临时目录 + 守卫脚本上动手，跑完必还原）：
 *   基线：守卫原样 + 暂存 `.self-upgrade/z.jsonl` → 期望 exit 1（拦下）
 *   反向：把守卫改成「永远放行」（把拦截条件改 false）→ 期望 exit 0
 *         此时判据的行为断言会红 → 判据非恒真
 *   还原：守卫脚本写回原文，并再跑一次确认仓库真实暂存区仍 PASS
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const GUARD = join(ROOT, 'scripts', 'check-self-upgrade-staged.mjs');
const ORIGINAL = readFileSync(GUARD, 'utf8');

const runGuard = (root) =>
  spawnSync(process.execPath, [GUARD], { cwd: root, encoding: 'utf8', timeout: 30_000 });

const git = (args, cwd) => spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 30_000 });

function makeRepo() {
  const root = mkdtempSync(join(tmpdir(), 'r119-red-'));
  git(['init', '-q'], root);
  git(['config', 'user.email', 'p@example.invalid'], root);
  git(['config', 'user.name', 'p'], root);
  writeFileSync(join(root, 'a.ts'), 'export const a = 1;\n');
  git(['add', 'a.ts'], root);
  git(['commit', '-q', '-m', 'init'], root);
  return root;
}

const root = makeRepo();
let baselineStatus = -1;
let brokenStatus = -1;
let brokenTail = '';
try {
  // 真暂存一个 .self-upgrade/ 下的文件（这就是闸的存在意义所在）
  mkdirSync(join(root, '.self-upgrade'), { recursive: true });
  writeFileSync(join(root, '.self-upgrade', 'z.jsonl'), '{}\n');
  git(['add', '.self-upgrade/z.jsonl'], root);

  baselineStatus = runGuard(root).status;

  // 反向：把守卫改成「永远放行」
  writeFileSync(GUARD, ORIGINAL.replace('if (matches.length > 0) {', 'if (false && matches.length > 0) {'));
  const red = runGuard(root);
  brokenStatus = red.status;
  brokenTail = red.stdout.trim().split('\n').slice(-1)[0];
} finally {
  writeFileSync(GUARD, ORIGINAL); // 还原守卫
  rmSync(root, { recursive: true, force: true });
}

const restored = runGuard(ROOT);
console.log('基线（真守卫 + 暂存 .self-upgrade/z.jsonl）→ exit', baselineStatus, '(期望 1)');
console.log('反向（守卫永远放行）→ exit', brokenStatus, '(期望 0 → 判据会红)');
console.log('  ', brokenTail);
console.log('还原后（仓库真实暂存区）→ exit', restored.status);
console.log('\n结论：', baselineStatus === 1 && brokenStatus === 0
  ? '判据非恒真（能红能绿）✓'
  : '判据恒真（装饰）✗');
