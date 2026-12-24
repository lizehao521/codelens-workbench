#!/usr/bin/env node
/**
 * protected 清单核对（只读；R21 · D4 约束的自检便民工具）
 *
 * `.self-upgrade/baseline.json` 的 protected 键是相对 `server/` 的 posix 路径。
 * 用法：
 *   node scripts/review/check-protected.mjs <路径> [<路径>...]
 * 路径可写仓库相对（server/src/...）或 server 相对（src/...）。命中即打印 PROTECTED。
 * 退出码：0（全部检查完；是否命中看输出），永不写盘。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const baseline = JSON.parse(readFileSync(path.join(repoRoot, '.self-upgrade', 'baseline.json'), 'utf8'));
const protectedMap = baseline.protected && typeof baseline.protected === 'object' ? baseline.protected : {};
const allowed = new Set(Array.isArray(baseline.allowed) ? baseline.allowed : []);

const inputs = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (inputs.length === 0) {
  console.error('用法：node scripts/review/check-protected.mjs <路径> [<路径>...]');
  process.exit(2);
}

let hits = 0;
for (const raw of inputs) {
  const repoRel = raw.replace(/\\/g, '/').replace(/^\.\//, '');
  const serverRel = repoRel.startsWith('server/') ? repoRel.slice('server/'.length) : repoRel;
  const isProtected = Object.prototype.hasOwnProperty.call(protectedMap, serverRel);
  const isAllowed = allowed.has(serverRel);
  console.log(`${isProtected ? 'PROTECTED' : 'free     '}${isAllowed ? ' (allowed)' : ''}  ${serverRel}`);
  if (isProtected) hits += 1;
}
console.log(`--- ${hits}/${inputs.length} 命中 protected（baseline 共 ${Object.keys(protectedMap).length} 条）`);
