/**
 * R52-C4 · 收敛参数指纹的 JSON 等价语义（digestToolArgs / stableStringify）。
 *
 * 诊断（RSI-REVIEW-LOG-NEW-AUTO 2026-12-23 · convergence-detector.ts）：
 * `stableStringify` 不按 JSON 语义处理 undefined —— 对象里值为 undefined 的属性被写成
 * 字面量 `"b":undefined`，数组里的 undefined 也照写 → `{a:1,b:undefined}` 与 `{a:1}`
 * 的 digest 不同。等价参数被当成「有进展」→ 收敛计数反复清零（run 只能靠硬闸兜底）。
 * 同源 `digestToolArgs` 此前 0 判据（server/tests 0 命中）。
 *
 * 口径：同一份参数（JSON 语义）→ 同一 digest；真实差异（取值 / 键 / null）必须不同。
 */
import { describe, expect, it } from 'vitest';
import { ConvergenceDetector, buildRoundSignature, digestToolArgs } from '../src/services/agent/convergence-detector.js';
import type { RunToolRecord } from '../src/types/run-state.js';

function tool(callId: string, args: unknown): RunToolRecord {
  return {
    callId, name: 'fs_read', iteration: 1, status: 'success', startedAt: 0, durationMs: 1,
    risk: 'low', approvalMode: 'none', effectReversible: null, resultSummary: 'same', errorCode: null,
    argsDigest: digestToolArgs(args),
  };
}

describe('R52-C4 · digestToolArgs 的 JSON 等价语义', () => {
  it('对象里值为 undefined 的属性不参与 digest（与 JSON.stringify 同语义）', () => {
    expect(digestToolArgs({ a: 1, b: undefined })).toBe(digestToolArgs({ a: 1 }));
  });

  it('嵌套对象的 undefined 属性同样不参与', () => {
    expect(digestToolArgs({ o: { x: 1, y: undefined }, k: 'v' })).toBe(digestToolArgs({ o: { x: 1 }, k: 'v' }));
  });

  it('数组里的 undefined / 稀疏洞按 JSON 语义等价于 null', () => {
    expect(digestToolArgs([1, undefined, 2])).toBe(digestToolArgs([1, null, 2]));
    const sparse: unknown[] = [1, , 2]; // eslint-disable-line no-sparse-arrays
    expect(digestToolArgs(sparse)).toBe(digestToolArgs([1, null, 2]));
  });

  it('键序无关仍成立；真实取值差异与 null 不得被抹平（防反向假绿）', () => {
    expect(digestToolArgs({ a: 1, b: 2 })).toBe(digestToolArgs({ b: 2, a: 1 }));
    expect(digestToolArgs({ path: 'f.ts', lineStart: 1 })).not.toBe(digestToolArgs({ path: 'f.ts', lineStart: 78 }));
    expect(digestToolArgs({ a: 1 })).not.toBe(digestToolArgs({ a: 1, b: null }));
  });

  it('极端入参不抛且确定（undefined / 字符串）', () => {
    expect(() => digestToolArgs(undefined)).not.toThrow();
    expect(digestToolArgs(undefined)).toBe(digestToolArgs(undefined));
    expect(digestToolArgs('{"raw":true}')).toBe(digestToolArgs('{"raw":true}'));
  });

  it('端到端：仅多 undefined 键的等价调用不再把收敛计数清零', () => {
    const d = new ConvergenceDetector(2);
    const s1 = { tools: [tool('c1', { path: 'f.ts', lineStart: 1 })], fileChanges: [] };
    const s2 = {
      tools: [tool('c1', { path: 'f.ts', lineStart: 1 }), tool('c2', { lineStart: 1, path: 'f.ts', unused: undefined })],
      fileChanges: [],
    };
    expect(d.record(buildRoundSignature(s1, 0, 0))).toEqual({ streak: 1, converged: false });
    expect(d.record(buildRoundSignature(s2, 1, 0))).toEqual({ streak: 2, converged: true });
  });
});
