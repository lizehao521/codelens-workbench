/**
 * R119 自用验用（dogfooding）：B-3 守卫接线后，通过**真实入口**跑一次。
 *
 * 三条真实入口：
 *   ① 根 package.json 的 `npm run check:self-upgrade-staged`（本轮之前就有的入口）
 *   ② server/package.json 的 `check:self-upgrade-staged`（本轮新增，接进 test:acceptance）
 *   ③ 判据通道 `vitest run tests/scripts/check-self-upgrade-staged.test.ts`（本轮新增）
 *
 * 痕迹：docs/review/round119-dogfood.txt
 * 注意：① ② 用 spawnSync 调 npm（只读），③ 由外部单独跑并记入痕迹。
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const lines = [];
const log = (s) => { lines.push(s); console.log(s); };

log('=== R119 自用验用：B-3 守卫接线后的真实入口 ===');

const run = (label, cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 120_000, shell: process.platform === 'win32' });
  const tail = (r.stdout || '').trim().split('\n').slice(-2).join(' | ');
  log(`\n[${label}]`);
  log(`  cwd: ${cwd}`);
  log(`  exit: ${r.status}`);
  log(`  stdout: ${tail}`);
  if (r.stderr && r.stderr.trim()) log(`  stderr: ${r.stderr.trim().split('\n').slice(-2).join(' | ')}`);
  return r.status;
};

// ① 根入口（本轮之前就有，但从没人自动化调用）
const s1 = run('入口① 根 npm run check:self-upgrade-staged', 'npm', ['run', '--silent', 'check:self-upgrade-staged'], ROOT);

// ② server 包入口（本轮新增，接进 test:acceptance 链尾）
const s2 = run('入口② server npm run check:self-upgrade-staged', 'npm', ['run', '--silent', 'check:self-upgrade-staged'], join(ROOT, 'server'));

// ③ 直接 node 跑守卫（server 上下文，测相对路径解析）
const s3 = run('入口③ node ../scripts/check-self-upgrade-staged.mjs（server cwd）', process.execPath,
  [join(ROOT, 'scripts', 'check-self-upgrade-staged.mjs')], join(ROOT, 'server'));

const pass = s1 === 0 && s2 === 0 && s3 === 0;
log(`\n=== 结论：pass=${pass}（三条真实入口全部 exit 0）===`);

writeFileSync(join(ROOT, 'docs', 'review', 'round119-dogfood.txt'), `${lines.join('\n')}\n`, 'utf8');
log(`痕迹已写：docs/review/round119-dogfood.txt`);
