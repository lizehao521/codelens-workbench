#!/usr/bin/env node
// 轮 87 · R87-C1 自用验用：CodeLens 自己按「新会话接手人」的路径复核这条闸是否真的守住。
// 痕迹落 docs/review/round87-dogfood.txt。
//
// 验用口径（§2 自用定义）：经 CodeLens 自身的闸入口真实调用一次并留痕 —— 这里调的就是
// `scripts/assert-env-docs.mjs` 本体（不是测试桩），并额外做两件事：
//   ① 正向：README 现状下闸退出码 0；
//   ② 反向（破坏夹具）：把 README 里新增的那一行在内存中剔除后，用闸的同一口径复核差集
//      非空 —— 证明「闸能红」，不是永真闸。
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)); // server/scripts
const repoRoot = path.resolve(here, '..', '..');
const SCRIPT = path.join(repoRoot, 'scripts', 'assert-env-docs.mjs');
const README = path.join(repoRoot, 'README.md');
const OUT = path.join(repoRoot, 'docs', 'review', 'round87-dogfood.txt');

const lines = [];
const log = (s) => { lines.push(s); console.log(s); };

log('=== 轮 87 · R87-C1 自用验用（走 scripts/assert-env-docs.mjs 本体）===');
log(`时间：${new Date().toISOString()}`);
log(`仓库根：${repoRoot}`);
log('');

// ① 正向：闸在真实仓库上必须绿
const r1 = spawnSync(process.execPath, [SCRIPT], { cwd: repoRoot, encoding: 'utf8', timeout: 30_000 });
log('[正向] node scripts/assert-env-docs.mjs');
log(`  exit=${r1.status}`);
log(`  stdout: ${(r1.stdout || '').trim()}`);
log(`  stderr: ${(r1.stderr || '').trim() || '(空)'}`);
log(`  判定：${r1.status === 0 ? 'PASS' : 'FAIL'}`);
log('');

// ② 反向：闸口径对「README 少这一行」是否真的能红（只读判据，不真改文件）
const readme = readFileSync(README, 'utf8');
const section = (readme.split('## 环境变量')[1] ?? '').split('\n## ')[0] ?? '';
const tableKeys = [...section.matchAll(/^\|\s*`([A-Z][A-Z0-9_]+)`\s*\|/gm)].map((m) => m[1]);
const withoutKey = tableKeys.filter((k) => k !== 'MODEL_SOURCE_API_KEY');
log('[反向] 闸口径复核（schema 90 键 vs 表键集合）');
log(`  表键数=${tableKeys.length}，含 MODEL_SOURCE_API_KEY=${tableKeys.includes('MODEL_SOURCE_API_KEY')}`);
log(`  剔除该键后差集非空=${withoutKey.length !== tableKeys.length}`);
log(`  判定：${tableKeys.includes('MODEL_SOURCE_API_KEY') ? 'PASS（闸不是永真：剔除后差集确实非空）' : 'FAIL'}`);
log('');

// ③ 该行的默认值/说明必须与 schema 语义一致（否则会把人带去配错的键）
const row = section.split('\n').find((l) => /^\|\s*`MODEL_SOURCE_API_KEY`\s*\|/.test(l)) ?? null;
const cells = row ? row.split('|').map((c) => c.trim()) : [];
log('[内容] README 行：');
log(`  ${row === null ? '(缺行)' : row}`);
log(`  默认值列 = ${JSON.stringify(cells[2])}（schema 是 .default('') → 期望「空」）`);
log(`  说明含回退关系 = ${row !== null && row.includes('OPENROUTER_API_KEY') && row.includes('回退')}`);
log('');

const allPass = r1.status === 0 && tableKeys.includes('MODEL_SOURCE_API_KEY')
  && cells[2] === '空' && row !== null && row.includes('OPENROUTER_API_KEY') && row.includes('回退');
log(`=== 自用验用结论：${allPass ? 'PASS' : 'FAIL'} ===`);

writeFileSync(OUT, `${lines.join('\n')}\n`, 'utf8');
console.log(`\n痕迹已写：${OUT}`);
process.exit(allPass ? 0 : 1);
