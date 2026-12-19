/**
 * Plan DAG 与主循环的接线层：把 RunLoopParams 展开成 runUnit 回调。
 *
 * 为什么单独成模块：agent-loop.service.ts 的行数棘轮是 1550 / 1550 零余量，
 * 编排逻辑一律住进新模块，主循环只保留一行调用；这样「计划模式是否接管」
 * 的判据仍留在主循环的出口处（一眼可验），细节不占主循环行数。
 */
import type { AgentRunStage } from '../../types/agent-events.js';
import type { RunLoopParams } from '../agent/agent-loop.service.js';
import { runPlanMode } from './plan-mode.js';

export interface PlanBranchHost {
  /** 为单条交付物落一条 user 消息（与主入口同款 insert），返回行至少含 id。 */
  insertMessage: (text: string) => { id: string };
  /** 复用主循环跑单条交付物；传参已换 message / userMsg。 */
  runLoop: (p: RunLoopParams) => Promise<void>;
  emitStage: (stage: AgentRunStage, detail: string | null) => void;
}

/**
 * 计划模式分支。
 * @returns true = 已由计划模式接管（调用方直接 return，不再走单轮 runLoop）。
 */
export async function runPlanBranch(p: RunLoopParams, host: PlanBranchHost): Promise<boolean> {
  const { req, status } = p;
  const plan = await runPlanMode(req, {
    emitStage: (stage, detail) => host.emitStage(stage as AgentRunStage, detail ?? null),
    runUnit: async (unitText) => {
      const unitMsg = host.insertMessage(unitText);
      await host.runLoop({ ...p, req: { ...req, message: unitText }, userMsg: unitMsg });
      // 单条失败不回滚已完成的交付物，但整条分支按「是否接管」返回，
      // 失败信息由主循环的 status 汇总，避免在此重复发明状态机。
      return { ok: status.value === 'ok', summary: unitText.slice(0, 40) };
    },
  });
  return plan.units > 0;
}
