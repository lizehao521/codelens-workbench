/**
 * 诊断扫描（R127-C1）：`docs/review/` 下自用探针 / 判据辅助脚本的「根解析」写法普查。
 * 目的：找出「依赖 cwd 的根解析」（process.cwd() / 裸 __dirname）vs「脚本位置锚定」
 *       （resolve(dirname(fileURLToPath(import.meta.url)), '../..')）。
 * 只读，不写盘。
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const DIR = path.join(ROOT, 'docs', 'review');
const files = readdirSync(DIR).filter((f) => f.endsWith('.mjs'));
const rows = [];
for (const f of files) {
  const src = readFileSync(path.join(DIR, f), 'utf8');
  const hasCwd = /process\.cwd\(\)/.test(src);
  const hasUrl = /import\.meta\.url/.test(src);
  const hasRepoRoot = /REPO_ROOT/.test(src);
  const lines = src.split('\n');
  const cwdLines = lines
    .map((l, i) => ({ l, i: i + 1 }))
    .filter((x) => x.l.includes('process.cwd()'))
    .map((x) => `${x.i}:${x.l.trim().slice(0, 90)}`);
  rows.push({ f, hasCwd, hasUrl, hasRepoRoot, cwdLines });
}
const cwdOnly = rows.filter((r) => r.hasCwd && !r.hasUrl);
const both = rows.filter((r) => r.hasCwd && r.hasUrl);
console.log(`扫描 docs/review/*.mjs：${rows.length} 个文件`);
console.log(`  用 process.cwd() 且无 import.meta.url：${cwdOnly.length}`);
for (const r of cwdOnly) console.log(`    - ${r.f}  ${r.cwdLines.join(' | ')}`);
console.log(`  两者都出现（可能有回退逻辑）：${both.length}`);
for (const r of both) console.log(`    - ${r.f}`);
console.log(`  含 REPO_ROOT：${rows.filter((r) => r.hasRepoRoot).map((r) => r.f).join(', ') || '（无）'}`);
