/**
 * R91-C1 自用验用 —— 走**闸本体**（不是只跑单测）：`scripts/check-file-size.mjs` + 判据塔机械层。
 *
 * 判据塔 L0 口径：机械判据必须能被破坏夹具打红，否则不是判据是装饰。
 * 本脚本做两件事：
 *   ① 闸本体正跑（行数棘轮）—— 必须 exit 0；
 *   ② 反向证「闸不是永真」—— 造一个超线文件，闸必须 exit 1。
 * 输出落到 docs/review/round91-dogfood.txt。
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const lines = [];

function run(label, args) {
  try {
    const out = execFileSync(process.execPath, args, { cwd: REPO, encoding: 'utf8' });
    lines.push(`[${label}] exit=0`);
    lines.push(out.trim());
    return { code: 0, out };
  } catch (e) {
    const out = String(e.stdout ?? '');
    lines.push(`[${label}] exit=${e.status ?? 1}`);
    lines.push(out.trim());
    return { code: e.status ?? 1, out };
  }
}

// ① 闸本体正跑
const gate = run('行数棘轮闸 · 正跑', ['scripts/check-file-size.mjs']);

// ② 反向证「闸不是永真」：临时造一个 400 行的未豁免文件，闸必须红
const tmp = path.join(REPO, 'server', 'src', '__r91_dogfood_over_limit__.ts');
writeFileSync(tmp, Array.from({ length: 400 }, (_, i) => `// line ${i}`).join('\n') + '\n', 'utf8');
const bad = run('行数棘轮闸 · 反向（400 行未豁免文件）', ['scripts/check-file-size.mjs']);
// 清理（best-effort）
try {
  const { rmSync } = await import('node:fs');
  rmSync(tmp, { force: true });
} catch { /* 忽略 */ }

const verdict = gate.code === 0 && bad.code !== 0 ? 'PASS' : 'FAIL';
lines.push('');
lines.push(`结论：${verdict}（正跑 exit=${gate.code}；反向 exit=${bad.code} —— 闸能红也能绿）`);

writeFileSync(path.join(REPO, 'docs', 'review', 'round91-dogfood.txt'), lines.join('\n') + '\n', 'utf8');
console.log(lines.join('\n'));
