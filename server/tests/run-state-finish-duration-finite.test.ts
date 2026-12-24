/**
 * R52-C3 · RunStateService.finish 的 durationMs 口径（并入 sanitizeCost）。
 *
 * R50-C2 定下「state.cost 的 13 个数值字段必须经 sanitizeCost，不得再有 state.cost.* 直写」；
 * finish 里 durationMs 却是 sanitizeCost **之后**的一句直写：legacy / 篡改 state_json 的
 * startedAt 缺失 → endedAt - undefined = NaN → JSON.stringify 变 **null** 落 state_json
 * （startedAt 在未来 → 负值同样落盘）。buildRunReport 再 sanitize 只救报告，救不了落盘行。
 * 本文件钉死：写侧与投影侧同口径（有限非负），且不得回退成直写。
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { RunStateService } from '../src/services/agent/run-state.service.js';

let db: Db;

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
});

afterEach(() => {
  db.close();
});

function start(svc: RunStateService, runId: string): void {
  svc.start({ runId, sessionId: 'se_r52', provider: 'p', model: 'm', channel: 'native' });
}

/** 直接改 state_json，模拟 legacy / 篡改行（startedAt 缺失或未来时间）。 */
function patchStartedAt(runId: string, startedAt: number | undefined): void {
  const row = db.get<{ state_json: string }>('SELECT state_json FROM agent_runs WHERE run_id = ?', [runId]);
  const state = JSON.parse(row!.state_json) as Record<string, unknown>;
  if (startedAt === undefined) delete state.startedAt;
  else state.startedAt = startedAt;
  db.run('UPDATE agent_runs SET state_json = ? WHERE run_id = ?', [JSON.stringify(state), runId]);
}

function persistedCost(runId: string): Record<string, unknown> {
  const row = db.get<{ state_json: string }>('SELECT state_json FROM agent_runs WHERE run_id = ?', [runId]);
  return (JSON.parse(row!.state_json) as { cost: Record<string, unknown> }).cost;
}

describe('R52-C3 · finish 的 durationMs 有限非负（并入 sanitizeCost）', () => {
  it('legacy 行缺 startedAt：durationMs 写 0（不得是 NaN → JSON null）', async () => {
    const svc = new RunStateService(db);
    start(svc, 'run_legacy');
    patchStartedAt('run_legacy', undefined);
    const report = await svc.finish('run_legacy', 'ok', 'stop', { promptTokens: 10, completionTokens: 5 });
    expect(svc.get('run_legacy')!.cost.durationMs).toBe(0);
    expect(persistedCost('run_legacy').durationMs).toBe(0);
    expect(report!.durationMs).toBe(0);
    expect(report!.summary).toContain('耗时 0.0s');
    expect(report!.summary).not.toContain('NaN');
  });

  it('startedAt 在未来（时钟回拨）：负时长夹 0', async () => {
    const svc = new RunStateService(db);
    start(svc, 'run_future');
    patchStartedAt('run_future', Date.now() + 60_000);
    await svc.finish('run_future', 'ok', 'stop', { promptTokens: 1, completionTokens: 1 });
    expect(svc.get('run_future')!.cost.durationMs).toBe(0);
    expect(persistedCost('run_future').durationMs).toBe(0);
  });

  it('正常路径：durationMs 有限且与报告同源（同一函数）', async () => {
    const svc = new RunStateService(db);
    start(svc, 'run_ok');
    patchStartedAt('run_ok', Date.now() - 1_500);
    const report = await svc.finish('run_ok', 'ok', 'stop', { promptTokens: 2, completionTokens: 0 });
    const d = svc.get('run_ok')!.cost.durationMs;
    expect(Number.isFinite(d)).toBe(true);
    expect(d).toBeGreaterThanOrEqual(1_000);
    expect(report!.durationMs).toBe(d);
    expect(report!.summary).toContain(`耗时 ${(d / 1_000).toFixed(1)}s`);
  });

  it('静态护栏：run-state.service.ts 不得再直写 state.cost.<字段>（R50-C2 同口径）', () => {
    const src = readFileSync(new URL('../src/services/agent/run-state.service.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/state\.cost\.[A-Za-z]+\s*=/);
  });
});
