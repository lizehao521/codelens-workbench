/**
 * 判据 · gateway 策略拒绝归类（R34-C3 · 修复 · 空转 Q3）。
 *
 * 诊断（轮 34 · 双循环互审 → 实测）：
 *  - call-resolver / approval.service.revise 的映射是 `code === 'SECURITY_DENIED' ? 'security' : 'invalid_args'`
 *    → 治理启用后可达的 BUDGET_DENIED / CONTRACT_DENIED 被归为 invalid_args（TOOL_INVALID_ARGS），
 *    模型收到「参数不合法…请修正参数后重试」的假归因观察（预算/契约拒绝与参数无关）。
 *  - GatewayVerdict 的 false 分支类型缺 CONTRACT_DENIED（靠 `as GatewayVerdict` 强转掩盖）。
 *
 * 本文件钉住：
 *  1. BUDGET_DENIED → errorKind security / code TOOL_BUDGET_DENIED / 观察语「被预算守卫拒绝」；
 *  2. CONTRACT_DENIED → errorKind security / code TOOL_CONTRACT_DENIED / 观察语「被权限契约拒绝」；
 *  3. INVALID_ARGS 路径不变（回归）：invalid_args / TOOL_INVALID_ARGS / 「参数不合法」。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-denial-mapping.test.ts
 */
import { describe, expect, it } from 'vitest';
import { CallResolver } from '../src/services/agent/call-resolver.js';
import { CircuitBreaker } from '../src/services/agent/circuit-breaker.js';
import { BudgetAuthority } from '../src/services/governance/budget-authority.js';
import { ContractAuthority } from '../src/services/governance/contract-authority.js';
import { timeNowTool } from '../src/tools/builtin/time-now.tool.js';
import { buildReverseIndex } from '../src/utils/tool-name.js';
import type { ToolCallIR } from '../src/services/agent/turn-ir.js';
import type { ToolRegistry } from '../src/services/tools/registry.service.js';
import type { ToolCallRepository } from '../src/services/memory/tool-call.repository.js';
import type { SseWriter } from '../src/services/agent/sse-writer.js';

const registry = {
  canonicalNames: () => ['time.now'],
  get: (name: string) => (name === 'time.now' ? timeNowTool : undefined),
  isEnabled: () => true,
} as unknown as ToolRegistry;

interface Event {
  name: string;
  payload: Record<string, unknown>;
}

function makeResolver(opts: { budgetAuthority?: BudgetAuthority; contractAuthority?: ContractAuthority }): {
  r: CallResolver;
  finished: Array<{ id: string; patch: Record<string, unknown> }>;
  events: Event[];
} {
  let seq = 0;
  const finished: Array<{ id: string; patch: Record<string, unknown> }> = [];
  const events: Event[] = [];
  const r = new CallResolver({
    registry,
    toolCalls: {
      insert: (input: Record<string, unknown>) => ({ id: `row-${++seq}`, call_id: input.callId }),
      markFinished: (id: string, patch: Record<string, unknown>) => { finished.push({ id, patch }); },
      listBySession: () => [],
    } as unknown as ToolCallRepository,
    sse: { emit: (name: string, payload: Record<string, unknown>) => { events.push({ name, payload }); } } as unknown as SseWriter,
    sandboxRoot: process.cwd(),
    allowedDirs: [],
    budgetAuthority: opts.budgetAuthority,
    contractAuthority: opts.contractAuthority,
    reverseIndex: buildReverseIndex([timeNowTool]),
    breaker: new CircuitBreaker(),
  });
  return { r, finished, events };
}

function call(id: string, args: Record<string, unknown> = {}): ToolCallIR {
  return { id, name: 'time.now', arguments: args, rawArguments: JSON.stringify(args), channel: 'native' };
}

function errorOf(events: Event[]): { code?: string; kind?: string } | undefined {
  return events.find((e) => e.name === 'tool_result')?.payload.error as { code?: string; kind?: string } | undefined;
}

describe('R34-C3 · 策略拒绝归类（BUDGET / CONTRACT → policy security）', () => {
  it('BUDGET_DENIED：errorKind security / TOOL_BUDGET_DENIED / 观察语不再说参数不合法', async () => {
    const ba = new BudgetAuthority();
    ba.issueBudget('s-budget', { tokens: 1000, costUnits: 100, toolCalls: 1, wallClockMs: 60_000 });
    await ba.reserve('s-budget', { tokens: 1, costUnits: 0, toolCalls: 1, elapsedMs: 500 }); // 耗尽
    const { r, finished, events } = makeResolver({ budgetAuthority: ba });
    const resolved = await r.resolve([call('c1')], 's-budget', null, 1, 'native');
    expect(resolved.items).toHaveLength(0);
    const fb = resolved.feedback[0]!;
    expect(fb.errorKind).toBe('security');
    expect(fb.observation).toContain('被预算守卫拒绝');
    expect(fb.observation).not.toContain('参数不合法');
    expect(errorOf(events)).toMatchObject({ code: 'TOOL_BUDGET_DENIED', kind: 'security' });
    expect(finished[0]?.patch.errorKind).toBe('security');
  });

  it('CONTRACT_DENIED（已撤销契约）：errorKind security / TOOL_CONTRACT_DENIED / 观察语「被权限契约拒绝」', async () => {
    const ca = new ContractAuthority({ signingKey: 'r34-test-key' });
    ca.issueRoot('s-contract');
    ca.revokeSession('s-contract');
    const { r, events } = makeResolver({ contractAuthority: ca });
    const resolved = await r.resolve([call('c2')], 's-contract', null, 1, 'native');
    expect(resolved.items).toHaveLength(0);
    const fb = resolved.feedback[0]!;
    expect(fb.errorKind).toBe('security');
    expect(fb.observation).toContain('被权限契约拒绝');
    expect(errorOf(events)).toMatchObject({ code: 'TOOL_CONTRACT_DENIED', kind: 'security' });
  });

  it('INVALID_ARGS 路径不变（回归）：invalid_args / TOOL_INVALID_ARGS / 「参数不合法」', async () => {
    const { r, events } = makeResolver({});
    const resolved = await r.resolve([call('c3', { bogus: 1 })], 's-plain', null, 1, 'native');
    expect(resolved.items).toHaveLength(0);
    const fb = resolved.feedback[0]!;
    expect(fb.errorKind).toBe('invalid_args');
    expect(fb.observation).toContain('参数不合法');
    expect(errorOf(events)).toMatchObject({ code: 'TOOL_INVALID_ARGS', kind: 'invalid_args' });
  });
});
