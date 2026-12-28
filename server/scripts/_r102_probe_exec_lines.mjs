// 轮 102 · 事实取证：executor.service.ts 行数棘轮对照（拆行引入的红）。
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const rel = 'server/src/services/tools/executor.service.ts';
const baseline = JSON.parse(readFileSync(join(repo, 'scripts', 'file-size-baseline.json'), 'utf8'));

const head = execFileSync('git', ['-C', repo, 'show', `HEAD:${rel}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const cur = readFileSync(join(repo, rel), 'utf8');
const e = (baseline.entries || []).find((x) => x.file === rel);
console.log(`HEAD=${head.split('\n').length} 现在=${cur.split('\n').length} 上限=${e?.ceiling}`);

const hl = head.split('\n');
const cl = cur.split('\n');
// 找差异区间
let i = 0;
while (i < hl.length && i < cl.length && hl[i] === cl[i]) i++;
console.log(`首个差异行 L${i + 1}`);
let j = 0;
while (j < hl.length - i && j < cl.length - i && hl[hl.length - 1 - j] === cl[cl.length - 1 - j]) j++;
console.log(`尾部相同 ${j} 行`);
console.log(`--- HEAD 差异段 ---`);
for (let k = i; k < hl.length - j; k++) console.log(`${k + 1} ${hl[k]}`);
console.log(`--- 现在 差异段 ---`);
for (let k = i; k < cl.length - j; k++) console.log(`${k + 1} ${cl[k]}`);
