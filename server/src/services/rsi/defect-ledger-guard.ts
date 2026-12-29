/**
 * R127-C1：缺陷账本守卫——测试进程禁写生产账本。
 *
 * 实测根因：全量回归 / e2e 用例用 `upstreamTimeoutMs: 1000` + `fake.listen(0)`
 * 的本地假上游（每次一个随机端口）制造超时，run 收尾时缺陷登记闸把**生产默认路径**
 * 的账本当目标 —— 一次全量回归就往 `.self-upgrade/backlog.json` 灌一批
 * 「在 1s 内没有响应（127.0.0.1:<随机端口>）」的假 agent_actionable 缺陷
 * （账本取证：336 条，334 个互不相同的端口，全部命中 1s 特征）。
 *
 * 判据/自用验用必须注入 `CODELENS_DEFECT_BACKLOG` 或显式传 backlogPath；
 * 两者皆无且目标是生产默认路径 → 跳过并留痕。生产进程（非测试）行为不变。
 *
 * 独立成模块而不放 defect-registrar.ts：后者 298 行，已贴近 300 行棘轮上限。
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = fileURLToPath(new URL('../../..', import.meta.url));

/** 生产默认账本路径：`<repo>/.self-upgrade/backlog.json`。 */
export function productionBacklogPath(): string {
  return path.resolve(SERVER, '..', '.self-upgrade', 'backlog.json');
}

export function isTestProcessLedgerSkip(
  backlogPath: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const isTest = env.NODE_ENV === 'test' || env.VITEST !== undefined;
  const hasOverride = typeof env.CODELENS_DEFECT_BACKLOG === 'string' && env.CODELENS_DEFECT_BACKLOG.length > 0;
  return isTest && !hasOverride && path.resolve(backlogPath) === productionBacklogPath();
}
