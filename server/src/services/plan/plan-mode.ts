/**
 * Plan 模式入口 — 把 message 拆成交付物列表，映射成 TaskUnit 形状后交给 runPlan 执行。
 * 不直接碰 I/O；所有副作用通过 deps 回调注入。
 */
import { splitDeliverables } from './plan-splitter.js';
import { runPlan } from './plan-runner.js';
import type { TaskUnit } from './task-decomposer.js';

export interface PlanModeDeps {
  emitStage: (stage: string, detail?: string) => void;
  runUnit: (unitText: string) => Promise<{ ok: boolean; summary: string }>;
}

export async function runPlanMode(
  req: { message: string },
  deps: PlanModeDeps,
): Promise<{ ok: boolean; units: number }> {
  const splits = splitDeliverables(req.message);
  if (splits.length === 0) return { ok: true, units: 0 };

  // TaskUnit 是 task-decomposer 的完整 DAG 节点（含 title/goal/deps/writeScope/
  // acceptance/budget/execution/status/attempts 等字段）。plan 模式只需要 id +
  // 交付物文本，其余字段对 runPlan 的拓扑序执行无意义，故用 as unknown as TaskUnit
  // 绕过类型检查，只填 id 与 goal（作为交付物文本载体）。
  const units: TaskUnit[] = splits.map((s) =>
    ({ id: s.id, goal: s.text } as unknown as TaskUnit),
  );

  const result = await runPlan(
    units,
    async (unit) => deps.runUnit((unit as unknown as { goal: string }).goal),
    (unit, status) => deps.emitStage('plan:unit', `${unit.id}:${status}`),
  );

  return { ok: result.ok, units: result.units.length };
}