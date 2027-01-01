/**
 * eval/suites.ts 拆分接线判据（R148-T3-C1 · attribution=human）：
 *  - job_queue / bank_ledger 两项抽到独立模块后，EVAL_SUITES 以同一引用原位聚合，顺序不变；
 *  - 十二套件 id 顺序与内容指纹锁定为拆分前读数（characterization 基线）；
 *  - findSuite 按 id 返回新模块常量本体。
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { EVAL_SUITES, findSuite } from '../src/services/eval/suites.js';
import { JOB_QUEUE_SUITE } from '../src/services/eval/eval-suite-job-queue.js';
import { BANK_LEDGER_SUITE } from '../src/services/eval/eval-suite-bank-ledger.js';

const sha16 = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

describe('eval suites 拆分接线（R148-T3-C1）', () => {
  it('十二套件 id 顺序与拆分前完全一致', () => {
    expect(EVAL_SUITES.map((s) => s.id)).toEqual([
      'slugify',
      'chunk',
      'parse_kv',
      'interval_merge',
      'parse_query',
      'to_roman',
      'inventory_rollup',
      'job_queue',
      'csv_import',
      'json_patch',
      'bank_ledger',
      'rsi_report_parse',
    ]);
  });

  it('job_queue / bank_ledger 以新模块常量本体原位聚合（同一引用）', () => {
    expect(EVAL_SUITES[7]).toBe(JOB_QUEUE_SUITE);
    expect(EVAL_SUITES[10]).toBe(BANK_LEDGER_SUITE);
    expect(findSuite('job_queue')).toBe(JOB_QUEUE_SUITE);
    expect(findSuite('bank_ledger')).toBe(BANK_LEDGER_SUITE);
  });

  it('两项内容指纹锁定为拆分前读数（零行为变化）', () => {
    expect([JOB_QUEUE_SUITE.publicCases.length, JOB_QUEUE_SUITE.hiddenCases.length]).toEqual([2, 10]);
    expect([BANK_LEDGER_SUITE.publicCases.length, BANK_LEDGER_SUITE.hiddenCases.length]).toEqual([2, 14]);
    expect(sha16(JOB_QUEUE_SUITE)).toBe('4bf64c44c0d12dec');
    expect(sha16(BANK_LEDGER_SUITE)).toBe('07f3a9eda5743f7e');
    expect(sha16(EVAL_SUITES)).toBe('22884a48cfbe210b');
  });
});
