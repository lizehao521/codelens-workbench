/**
 * 默认沙箱根（C3：默认值也是判据）。
 *
 * 产品部署默认仍是 `<server>/workspace`（最小权限边界）。
 * 但从源码运行的 Codelens 仓库（server 的上级同时有 .git / package.json / client）
 * 默认取仓库根（DSH 工作区模式）——否则 Agent 的 fs.* 工具只能看到
 * server/workspace，改不到 server/src、client/src、scripts 等项目文件。
 *
 * 测试环境不参与仓库推断：单测的默认沙箱必须保持 workspace，避免把整个仓库根
 * 带进测试的默认路径。测试态口径与 `env.ts` 的 `loadDotEnv` 守卫同一条：
 * `NODE_ENV === 'test'` **或** `VITEST` 真值 —— 宿主带着 `NODE_ENV=development`
 * 跑 vitest 时（vitest 只在 NODE_ENV 未设置时补 'test'），只认 NODE_ENV 会走仓库
 * 推导把沙箱根指回仓库根，测试探针于是落进真实工作树（R134-C1 实测 `r31/`、`r35/`）。
 */
import { existsSync } from 'node:fs';
import path from 'node:path';

/** vitest 给 worker 设的 `VITEST` 是 'true'；只认真值，空串 / 'false' / '0' 都不算。模块内私有，不导出（避免死导出）。 */
function isVitestWorker(env: NodeJS.ProcessEnv = process.env): boolean {
  return ['true', '1'].includes((env.VITEST ?? '').trim().toLowerCase());
}

export function defaultSandboxRoot(packageRoot: string, nodeEnv: string): string {
  if (nodeEnv === 'test' || isVitestWorker()) return path.join(packageRoot, 'workspace');
  const repoRoot = path.resolve(packageRoot, '..');
  const isCodelensRepo =
    existsSync(path.join(repoRoot, '.git')) &&
    existsSync(path.join(repoRoot, 'package.json')) &&
    existsSync(path.join(repoRoot, 'client', 'package.json'));
  return isCodelensRepo ? repoRoot : path.join(packageRoot, 'workspace');
}