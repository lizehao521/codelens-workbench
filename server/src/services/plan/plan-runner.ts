/**
 * 计划执行器 — 纯逻辑：按拓扑序逐个执行 TaskUnit，失败即跳过后续。
 * 不碰 I/O，不 import 任何外部模块，只 import type。
 */
import type { TaskUnit } from './task-decomposer.js';

export interface PlanRunResult {
  units: Array<{ id: string; status: 'done' | 'failed' | 'skipped'; summary: string }>;
  ok: boolean;
  failedAt: string | null;
}

const MAX_SUMMARY = 300;

function truncate(s: string): string {
  return s.length > MAX_SUMMARY ? s.slice(0, MAX_SUMMARY) : s;
}

export async function runPlan(
  units: TaskUnit[],
  runUnit: (unit: TaskUnit) => Promise<{ ok: boolean; summary: string }>,
  onUnit?: (unit: TaskUnit, status: 'running' | 'done' | 'failed' | 'skipped') => void,
): Promise<PlanRunResult> {
  const results: PlanRunResult['units'] = [];
  let failedAt: string | null = null;

  for (const unit of units) {
    if (failedAt !== null) {
      results.push({ id: unit.id, status: 'skipped', summary: 'skipped: upstream failure' });
      onUnit?.(unit, 'skipped');
      continue;
    }
    onUnit?.(unit, 'running');
    let outcome: { ok: boolean; summary: string };
    try {
      outcome = await runUnit(unit);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      outcome = { ok: false, summary: truncate(message) };
    }
    if (outcome.ok) {
      results.push({ id: unit.id, status: 'done', summary: truncate(outcome.summary) });
      onUnit?.(unit, 'done');
    } else {
      results.push({ id: unit.id, status: 'failed', summary: truncate(outcome.summary) });
      onUnit?.(unit, 'failed');
      failedAt = unit.id;
    }
  }

  return { units: results, ok: failedAt === null, failedAt };
}
