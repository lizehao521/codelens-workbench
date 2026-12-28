/**
 * R119 探针 6：B-3 守卫的检出语义实测（真跑守卫脚本，不改仓库暂存区）。
 *
 * 关键问题：守卫只用 `git diff --cached --name-only` 判前 `startsWith('.self-upgrade/')`。
 *   1) 被 git 忽略的文件（.gitignore 命中）—— 正常不会被暂存，除非 -f。
 *   2) 重命名 / 删除 —— 只删不改名时路径仍以 .self-upgrade/ 开头 → 会被拦（偏严，可接受）。
 *   3) 路径前缀大小写 / 反斜杠 —— Windows 上 git 输出用正斜杠，OK。
 * 这里只做「守卫脚本对给定暂存清单的行为」离箱验证：用临时 git 仓库跑真守卫。
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const guard = join(ROOT, 'scripts', 'check-self-upgrade-staged.mjs');

function run(cmd, args, cwd) {
  try {
    return { code: 0, out: execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (e) {
    return { code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}

const tmp = mkdtempSync(join(tmpdir(), 'r119-b3-'));
try {
  run('git', ['init', '-q', tmp], tmp);
  run('git', ['config', 'user.email', 'probe@example.invalid'], tmp);
  run('git', ['config', 'user.name', 'probe'], tmp);
  mkdirSync(join(tmp, 'src'), { recursive: true });
  writeFileSync(join(tmp, 'src', 'a.ts'), 'export const a = 1;\n');
  run('git', ['add', 'src/a.ts'], tmp);
  const c1 = run('git', ['commit', '-q', '-m', 'init'], tmp);
  console.log('临时仓库 init commit:', c1.code === 0 ? 'OK' : `FAIL ${c1.out}`);

  // ① 只暂存普通文件 → 守卫应放行
  writeFileSync(join(tmp, 'src', 'b.ts'), 'export const b = 2;\n');
  run('git', ['add', 'src/b.ts'], tmp);
  const g1 = run('node', [guard], tmp);
  console.log(`① 暂存 src/b.ts → exit=${g1.code} (期望 0) ${g1.out.trim().split('\n').pop()}`);

  // ② 暂存 .self-upgrade/ 下文件 → 守卫应拦下
  mkdirSync(join(tmp, '.self-upgrade'), { recursive: true });
  writeFileSync(join(tmp, '.self-upgrade', 'x.jsonl'), '{"k":1}\n');
  run('git', ['add', '.self-upgrade/x.jsonl'], tmp);
  const g2 = run('node', [guard], tmp);
  console.log(`② 暂存 .self-upgrade/x.jsonl → exit=${g2.code} (期望 1)`);
  console.log('   输出首行:', g2.out.trim().split('\n')[0]);

  // ③ 同名前缀但非该目录（.self-upgrade2/）→ 不应误拦
  run('git', ['reset', '-q'], tmp);
  mkdirSync(join(tmp, '.self-upgrade2'), { recursive: true });
  writeFileSync(join(tmp, '.self-upgrade2', 'y.jsonl'), '{"k":2}\n');
  run('git', ['add', '.self-upgrade2/y.jsonl'], tmp);
  const g3 = run('node', [guard], tmp);
  console.log(`③ 暂存 .self-upgrade2/y.jsonl → exit=${g3.code} (期望 0，不误拦)`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
