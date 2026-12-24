/**
 * post-sync-verify 降级观察项追踪测试（轮 7 · R6-NEW-2 · 修复）。
 *
 * 旧实现 trackDegradedObservations 硬编码「落地前置条件」文案，报告换一份也输出同一句。
 * R7 对齐 R6-C17 口径：前置条件从 item.rawText 提取（`落地前置条件：` / `前置条件：`），
 * rawText 无信息时降级为「报告未提供」；状态/阻塞原因的既有判据保持不变。
 */
import { describe, it, expect } from 'vitest';
import { trackUncompleted } from '../src/services/post-sync-verify/tracker.js';
import type { UncompletedItem } from '../src/services/post-sync-verify/types.js';

const TCTX = { sandboxRoot: process.cwd() };

function item(rawText: string): UncompletedItem {
  return { category: '降级观察项', rawText, sectionRef: '3.2' };
}

describe('R6-NEW-2 降级观察项落地前置条件来自 rawText', () => {
  it('rawText 变更 → 落地前置条件随之变更（不再硬编码）', () => {
    const a = trackUncompleted(
      [item('D-11 D-12 D-13 D-14 D-15 D-16\n落地前置条件：先补调用方证据再定级')],
      TCTX,
    )[0]!;
    expect(a.落地前置条件).toBe('先补调用方证据再定级');

    const b = trackUncompleted(
      [item('D-11 D-12 D-13 D-14 D-15 D-16\n前置条件：等待上游回归')],
      TCTX,
    )[0]!;
    expect(b.落地前置条件).toBe('等待上游回归');
    expect(a.落地前置条件).not.toBe(b.落地前置条件);
  });

  it('rawText 无前置条件 → 报告未提供（不臆造业务结论）', () => {
    const r = trackUncompleted([item('D-11 D-12 D-13 D-14 D-15 D-16 跟踪中')], TCTX)[0]!;
    expect(r.落地前置条件).toBe('报告未提供');
    expect(r.落地前置条件).not.toBe('追调用方后判定非 correctness 红线，暂不修');
  });

  it('状态仍为待排期，编号缺号归因保持（D-11~D-16 缺 D-14）', () => {
    const r = trackUncompleted([item('D-11 D-12 D-13 D-15 D-16\n落地前置条件：x')], TCTX)[0]!;
    expect(r.当前状态).toBe('待排期');
    expect(r.阻塞原因).toBe('编号缺号：D-14');
    expect(r.红线约束标识).toBe('否');
  });
});
