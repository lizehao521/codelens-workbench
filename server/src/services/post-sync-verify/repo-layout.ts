/**
 * post-sync-verify 组件仓库布局解析器（轮 6 · R6-C15 · 裸奔#8 + 空转#5）。
 *
 * 旧状：各检查器对 sandboxRoot 的「上一级」猜测各说各话（tests/、scripts/、server/candidates
 * 各自试不同相对布局），tracker 更直接用 process.cwd() 当仓库根（判据挂错位）。
 *
 * 现约定：所有检查器与 trackUncompleted 统一从 ctx.sandboxRoot 出发，经
 * resolveRepoRoot 归一化为「仓库根」（探测 server/ 或 tests/+scripts/ 组合并缓存），
 * 本组件不再读取 process.cwd()。
 */
import { existsSync } from 'node:fs';
import path from 'node:path';

/** 解析缓存（同一 sandboxRoot 只探测一次；容量上限防无界增长）。 */
const repoRootCache = new Map<string, string>();
const CACHE_CAP = 500;

/** 判定目录是否像仓库根：含 server/ 目录，或同时含 tests/ 与 scripts/ 且不是带 src/ 的包目录。 */
function looksLikeRepoRoot(dir: string): boolean {
  if (existsSync(path.join(dir, 'server'))) return true;
  if (existsSync(path.join(dir, 'src'))) return false;
  return existsSync(path.join(dir, 'tests')) && existsSync(path.join(dir, 'scripts'));
}

/**
 * 把 sandboxRoot 归一化为仓库根：
 *  - sandboxRoot 本身像仓库根 → 原样返回；
 *  - sandboxRoot 是 server 目录（basename === 'server' 且其上级像仓库根）→ 返回上级；
 *  - 其余（如空沙箱 tmpdir）→ 原样返回，不猜。
 */
export function resolveRepoRoot(sandboxRoot: string): string {
  const cached = repoRootCache.get(sandboxRoot);
  if (cached !== undefined) return cached;
  let resolved = sandboxRoot;
  if (!looksLikeRepoRoot(sandboxRoot) && path.basename(sandboxRoot) === 'server') {
    const parent = path.dirname(sandboxRoot);
    if (looksLikeRepoRoot(parent)) resolved = parent;
  }
  if (repoRootCache.size >= CACHE_CAP) repoRootCache.clear();
  repoRootCache.set(sandboxRoot, resolved);
  return resolved;
}
