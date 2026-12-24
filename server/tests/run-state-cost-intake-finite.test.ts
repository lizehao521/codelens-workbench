/**
 * 轮 50 · R50-C2 / R50-C3 判据：RunStateService 成本**写入口径** + 成本阈值接线。
 *
 * 写侧口径 = **有限非负**（同 R47-C2 `finiteTokenCount`）：
 *  - `cost()` / `addReviewCost()` / `finish()` 三个 token 入口都把脏数字
 *    （NaN / ±Infinity / 负数）夹成 0 —— 不进 state_json、不进 report_json。
 *  - 旧实现：`+=` / `=` 直写 → JSON.stringify(NaN) = null → 账本「凭空归零」，
 *    汇报卡 summary 打出「token NaN（复核 NaN）」。
 *
 * R50-C3 接线：`RunStateServiceOptions.costTokenThreshold` 此前是死配置
 * （`?? 8000` 存进私有字段后从未读取）—— 本判据钉死「构造选项真的生效」。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { RunStateService } from '../src/services/agent/run-state.service.js';

let db: Db;

function start(svc: RunStateService, runId: string): void {
  svc.start({ runId, sessionId: 'se_r50', provider: 'p', model: 'm', channel: 'native' });
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
});

afterEach(() => {
  db.close();
});

describe('R50-C2 · RunStateService 成本写入口径（有限非负）', () => {
  it('addReviewCost：NaN / 负值不入账，合法值照常累加', async () => {
    const svc = new RunStateService(db);
    start(svc, 'run_rc');
    await svc.addReviewCost('run_rc', Number.NaN, -5);
    expect(svc.get('run_rc')!.cost.reviewPromptTokens).toBe(0);
    expect(svc.get('run_rc')!.cost.reviewCompletionTokens).toBe(0);
    await svc.addReviewCost('run_rc', 30, Number.POSITIVE_INFINITY);
    expect(svc.get('run_rc')!.cost.reviewPromptTokens).toBe(30);
    expect(svc.get('run_rc')!.cost.reviewCompletionTokens).toBe(0);
  });

  it('finish：usage 脏数字不入账（NaN → 0，另一维保留）', async () => {
    const svc = new RunStateService(db);
    start(svc, 'run_fin');
    const report = await svc.finish('run_fin', 'ok', 'stop', { promptTokens: Number.NaN, completionTokens: 7 });
    expect(report!.promptTokens).toBe(0);
    expect(report!.completionTokens).toBe(7);
    expect(svc.get('run_fin')!.cost.promptTokens).toBe(0);
    expect(svc.get('run_fin')!.cost.completionTokens).toBe(7);
  });

  it('cost()：部分写同样有限非负（Infinity / 负 / NaN 夹 0，合法值保留）', async () => {
    const svc = new RunStateService(db);
    start(svc, 'run_cost');
    await svc.cost('run_cost', {
      refinePromptTokens: Number.POSITIVE_INFINITY, refineCompletionTokens: -1,
      refineCalls: 2, refineDurationMs: Number.NaN,
    });
    const c = svc.get('run_cost')!.cost;
    expect(c.refinePromptTokens).toBe(0);
    expect(c.refineCompletionTokens).toBe(0);
    expect(c.refineDurationMs).toBe(0);
    expect(c.refineCalls).toBe(2);
  });
});

describe('R50-C3 · costTokenThreshold 接线（死配置 → 生效）', () => {
  it('构造选项生效：阈值 1000 时 1000 tokens 触发、999 不触发', async () => {
    const svc = new RunStateService(db, { costTokenThreshold: 1000 });
    start(svc, 'run_hit');
    const hit = await svc.finish('run_hit', 'ok', 'stop', { promptTokens: 900, completionTokens: 100 });
    expect(hit!.triggers).toContain('成本超阈值');
    expect(hit!.hasMaterialChange).toBe(true);
    start(svc, 'run_miss');
    const miss = await svc.finish('run_miss', 'ok', 'stop', { promptTokens: 900, completionTokens: 99 });
    expect(miss!.triggers).toEqual([]);
    expect(miss!.hasMaterialChange).toBe(false);
  });

  it('默认阈值 8000（runtime 不传选项时也生效）：9000 → 出卡；5000 → 不出卡', async () => {
    const svc = new RunStateService(db);
    start(svc, 'run_d1');
    const hit = await svc.finish('run_d1', 'ok', 'stop', { promptTokens: 9000, completionTokens: 0 });
    expect(hit!.triggers).toContain('成本超阈值');
    start(svc, 'run_d2');
    const miss = await svc.finish('run_d2', 'ok', 'stop', { promptTokens: 5000, completionTokens: 0 });
    expect(miss!.hasMaterialChange).toBe(false);
  });

  it('非法阈值（NaN）视为关闭：再大的用量也不触发', async () => {
    const svc = new RunStateService(db, { costTokenThreshold: Number.NaN });
    start(svc, 'run_bad');
    const r = await svc.finish('run_bad', 'ok', 'stop', { promptTokens: 999999, completionTokens: 0 });
    expect(r!.triggers).not.toContain('成本超阈值');
    expect(r!.hasMaterialChange).toBe(false);
  });
});
