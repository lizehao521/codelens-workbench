/**
 * judge.deep.ts — 深判「编排入口」薄门面（NEW39 / R25-02 第五刀）。
 *
 * 这是什么：对外仍导出 runDeep（签名不变），内部只做两段委托 ——
 * resolveDeepTarget 解析目标，失败即原样返回；成功则交给 runDeepWithTarget
 * 执行与落库。并发闸与快照加载仍留在 JudgeService.judgeDeep。
 *
 * 为何仍保留本文件：既有调用方只认 './judge.deep.js' 的 runDeep，保留门面可让
 * 调用方零修改；同时把 368 行的实现压到 300 行棘轮以内。
 *
 * 谁调用：judge.service.ts 的 JudgeService.judgeDeep。
 */
import type { JudgeRepository, JudgeRunRow } from '../../repositories/judge.repository.js';
import type { JudgeRunContextSnapshot } from './replay.js';
import type { JudgeDeepOptions, JudgeDeepResult } from './judge.contract.js';
import type { JudgeDeps } from './judge.service.js';
import { resolveDeepTarget } from './judge.deep-target.js';
import { runDeepWithTarget } from './judge.deep-run.js';

export async function runDeep(
  deps: JudgeDeps,
  repo: JudgeRepository,
  runId: number,
  row: JudgeRunRow,
  snapshot: JudgeRunContextSnapshot,
  opts: JudgeDeepOptions,
): Promise<JudgeDeepResult> {
  const resolution = resolveDeepTarget({ deps, runId, row, snapshot, opts });
  if (!resolution.ok) return resolution.result;
  return runDeepWithTarget({ deps, repo, runId, row, snapshot, opts }, resolution.target);
}
