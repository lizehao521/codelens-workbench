import { describe, expect, it, vi } from 'vitest';
import { runPlan } from '../src/services/plan/plan-runner.js';
import type { TaskUnit } from '../src/services/plan/task-decomposer.js';

function makeUnit(id: string): TaskUnit {
  return {
    id,
    title: `unit ${id}`,
    goal: 'g',
    deps: [],
    writeScope: [],
    readScope: [],
    acceptance: [],
    budget: { toolCalls: 1, maxLines: 10 },
    execution: { firstToolCall: 'fs.write', readPolicy: 'forbid' },
    status: 'pending',
    attempts: 0,
  };
}

describe('runPlan', () => {
  it('all units succeed', async () => {
    const units = [makeUnit('a'), makeUnit('b'), makeUnit('c')];
    const runUnit = vi.fn(async () => ({ ok: true, summary: 'ok' }));
    const onUnit = vi.fn();
    const result = await runPlan(units, runUnit, onUnit);
    expect(result.ok).toBe(true);
    expect(result.failedAt).toBeNull();
    expect(result.units.map((u) => u.status)).toEqual(['done', 'done', 'done']);
    expect(runUnit).toHaveBeenCalledTimes(3);
  });

  it('middle unit failure skips the rest', async () => {
    const units = [makeUnit('a'), makeUnit('b'), makeUnit('c')];
    const runUnit = async (unit: TaskUnit) =>
      unit.id === 'b' ? { ok: false, summary: 'boom' } : { ok: true, summary: 'ok' };
    const onUnit = vi.fn();
    const result = await runPlan(units, runUnit, onUnit);
    expect(result.ok).toBe(false);
    expect(result.failedAt).toBe('b');
    expect(result.units.map((u) => u.status)).toEqual(['done', 'failed', 'skipped']);
    expect(onUnit).toHaveBeenCalledWith(units[2], 'skipped');
  });

  it('thrown exception counts as failure and does not propagate', async () => {
    const units = [makeUnit('a'), makeUnit('b')];
    const runUnit = async (unit: TaskUnit) => {
      if (unit.id === 'a') throw new Error('exploded');
      return { ok: true, summary: 'ok' };
    };
    const result = await runPlan(units, runUnit);
    expect(result.ok).toBe(false);
    expect(result.failedAt).toBe('a');
    expect(result.units[0]).toMatchObject({ status: 'failed', summary: 'exploded' });
    expect(result.units[1].status).toBe('skipped');
  });
});
