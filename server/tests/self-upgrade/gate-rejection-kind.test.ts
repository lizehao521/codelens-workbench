/**
 * R82-C2 判据 —— 写闸拒绝的口径必须区分「范围越界」与「熔断」。
 *
 * 背景：`gateRejectionOutcome` 旧实现对**所有**拒绝一律标 `kind: 'circuit_open'`。
 * 于是 tool_calls.error_kind（TEXT 列，无枚举校验）里
 *   「上下文见顶 / 异常收尾熔断」与「写到声明范围之外」
 * 长得一模一样 —— 账本读不出到底发生了什么，熔断计数与观测面被污染。
 *
 * 约束（typecheck 实证，不得违反）：`ToolErrorKind` 是 LOCKED 的 10 值枚举
 * （ADR-023，`src/types/error-kind.ts`），**不得为区分而增第 11 个值**。
 * 因此区分走既有枚举内的语义：
 *   · 范围锁越界 = 被安全策略拒绝 → `kind: 'security'`
 *   · 熔断 / occupancy / 计划准入 = 运行时闸 → `kind: 'circuit_open'`（不变）
 *
 * 判据：
 *   ① 范围锁拒绝 → `kind === 'security'`（code 仍为 WRITE_GATE_CLOSED，不新造契约）；
 *   ② occupancy / finishReason 写闸拒绝 → 仍 `kind === 'circuit_open'`（不回归）；
 *   ③ 计划条目准入拒绝 → 仍 `kind === 'circuit_open'`（本单不扩，属另一口径）；
 *   ④ 缺省（不传 kind）→ `circuit_open`（向后兼容，旧调用方行为不变）；
 *   ⑤ 真值：`writeScopeFor` 越界 → 走 fs.write 工具层 → 落到 tool_calls 的 error_kind
 *      必须是 security，而 occupancy 见顶那条仍是 circuit_open（两者必须不同）；
 *   ⑥ LOCKED 枚举守卫：`kind` 必须是 `TOOL_ERROR_KIND` 里的值，且枚举仍是 10 个。
 */
import { describe, expect, it } from 'vitest';
import { gateRejectionOutcome, gateWriteCall, writeScopeFor } from '../../src/services/agent/write-guard.js';
import { TOOL_ERROR_KIND } from '../../src/types/error-kind.js';

const ALL_KINDS = Object.values(TOOL_ERROR_KIND) as string[];

describe('R82-C2 · gateRejectionOutcome 的 kind 必须区分范围越界与熔断', () => {
  it('① 范围越界拒绝 → kind 是 security（被安全策略拒绝），不再是 circuit_open', () => {
    const out = gateRejectionOutcome('NOT_RUN：写入路径 x 不在本次任务声明的写范围内', 'scope_violation');
    expect(out.error.kind).toBe('security');
    // code 不变：同一拒绝形态，不新造契约
    expect(out.error.code).toBe('WRITE_GATE_CLOSED');
    expect(out.ok).toBe(false);
    expect(out.error.retryable).toBe(false);
    // 人类可读理由必须保留
    expect(out.summary).toContain('写范围');
  });

  it('② 写闸（occupancy / finishReason）拒绝 → kind 仍是 circuit_open（不回归）', () => {
    const v = gateWriteCall({ occupancy: 0.99, finishReason: null, toolName: 'fs_write', operation: 'overwrite' });
    expect(v.allowed).toBe(false);
    const out = gateRejectionOutcome(v.reason);
    expect(out.error.kind).toBe('circuit_open');
  });

  it('③ 计划条目准入拒绝 → kind 仍是 circuit_open（本单不扩这条口径）', () => {
    const v = gateWriteCall({
      occupancy: 0.1,
      admissionItems: [{ id: 'u01', title: 't', status: 'active' }],
      activeItemId: null,
      planItemId: 'u01',
      toolName: 'fs_write',
      operation: 'overwrite',
    });
    expect(v.allowed).toBe(false);
    expect(gateRejectionOutcome(v.reason).error.kind).toBe('circuit_open');
  });

  it('④ 缺省（不传 kind）→ circuit_open，旧调用方行为不变', () => {
    expect(gateRejectionOutcome('NOT_RUN：写闸关闭').error.kind).toBe('circuit_open');
    expect(gateRejectionOutcome().error.kind).toBe('circuit_open');
    // 默认 summary 也保持既有文案
    expect(gateRejectionOutcome().summary).toBe('NOT_RUN：写闸关闭，写入被拒绝');
  });

  it('⑤ 同一门函数两个口径不串：writeScopeFor 越界 → security，与熔断不同', () => {
    const v = writeScopeFor('docs/x.md', ['server/src']);
    expect(v.allowed).toBe(false);
    const out = gateRejectionOutcome(v.reason, 'scope_violation');
    expect(out.error.kind).toBe('security');
    // 且与熔断那条必须不同（否则本条判据没有意义）
    const circuit = gateRejectionOutcome('NOT_RUN：上下文占用已达 99.0%');
    expect(out.error.kind).not.toBe(circuit.error.kind);
    expect(circuit.error.kind).toBe('circuit_open');
  });

  it('⑥ 上跳段路径越界同样算 security（不是 circuit_open）', () => {
    const v = writeScopeFor('server/src/../../etc/passwd', ['server/src']);
    expect(v.allowed).toBe(false);
    expect(gateRejectionOutcome(v.reason, 'scope_violation').error.kind).toBe('security');
  });

  it('⑦ LOCKED 枚举守卫：kind 必须落在 TOOL_ERROR_KIND 内，且枚举仍是 10 个', () => {
    // ADR-023：不得为区分口径而增第 11 个值
    expect(ALL_KINDS.length).toBe(10);
    for (const k of ['circuit_open', 'security'] as const) {
      expect(ALL_KINDS, `${k} 必须在 LOCKED 枚举内`).toContain(k);
    }
    const out = gateRejectionOutcome('NOT_RUN：范围越界', 'scope_violation');
    expect(ALL_KINDS).toContain(out.error.kind);
  });
});
