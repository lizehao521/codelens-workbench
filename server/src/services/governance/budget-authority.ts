/**
 * 预算权威服务 —— 装配层门面（A-15 落地，补 B-F1~F5）。
 *
 * 纯函数内核（budget-guard.ts）不持有共享状态；并发/时序/委托记账在此装配层解决：
 *  - B-F1/F4：单会话串行队列（mutex），reserve 内 preflight + 原子扣减，杜绝并发超支/中间态。
 *  - B-F2：probe 串行化并去重，同一冷却窗内仅一次探测生效，防 half-open 状态翻腾。
 *  - B-F3：熔断闭合时清空样本窗口，防旧样本即时再熔断（flapping）。
 *  - B-F5：委托从父可用额度记账扣减 + 深度上限，杜绝指数级放大。
 *  - R34-C1：账本空闲淘汰（touchedAt + pruneIdle）——长驻进程的 ledgers Map 不再只增不减。
 *  - R34-C2：执行前原子预扣（reserveForTool）——关闭「gateway 快照放行 → 执行后结算」的并发超发窗口。
 *  - R35-C1：token-velocity 熔断接线（noteTurnTokens 逐轮采样；窗口内高消耗过半跳闸；probe 生产调用）。
 *  - R35-C2：未执行调用的预扣退回（refund / refundForTool）——审批拒绝/过期等未跑到的调用不扣预算。
 *
 * 启用语义（向后兼容）：只有显式 issueBudget 的会话才 gateFor 产出 ctx；
 * 未签发会话返回 undefined → gateway 原样放行，现有行为不变。
 */
import {
  remaining, preflight, consume, velocityBreaker, coolDown,
  isValidBudget, isValidRequest, type Budget, type Usage, type SpendRequest, type CircuitState,
} from './budget-guard.js';
import type { BudgetGateContext } from './budget-gate.js';
import { estimateTextTokens } from '../agent/token-estimator.js';

const MAX_DEPTH = 5;
/** R35-C1：token-velocity 采样窗（最近 N 轮）/ 高消耗线（单轮 ≥ 会话 token 预算的 10%）/ 最少样本数。 */
export const TOKEN_VELOCITY_WINDOW = 4;
export const TOKEN_VELOCITY_HIGH_RATIO = 0.1;
export const TOKEN_VELOCITY_MIN_SAMPLES = 2;
interface Ledger {
  budget: Budget;
  usage: Usage;
  circuit: CircuitState;
  samples: number[];
  openedAt: number;
  depth: number;
  chain: Promise<unknown>;
  probing: boolean;
  /** R34-C1：最近一次活动时刻（签发/预扣/探测/熔断/委托/清窗）——空闲淘汰的唯一依据。 */
  touchedAt: number;
}

/** Promise 串行队列：把 fn 挂到会话链尾，保证同会话操作原子顺序执行。 */
function enqueue<T>(l: Ledger, fn: () => T | Promise<T>): Promise<T> {
  const next = l.chain.then(fn, fn);
  l.chain = next.catch(() => undefined);
  return next;
}

export class BudgetAuthority {
  private readonly ledgers = new Map<string, Ledger>();
  private now: () => number;

  constructor(opts?: { now?: () => number }) { this.now = opts?.now ?? Date.now; }

  /** 为会话签发预算账本（默认全部四维上限）。 */
  issueBudget(sessionId: string, budget: Budget, depth = 0): void {
    this.ledgers.set(sessionId, {
      budget: { ...budget }, usage: { tokens: 0, costUnits: 0, toolCalls: 0, elapsedMs: 0 },
      circuit: 'closed', samples: [], openedAt: 0, depth, chain: Promise.resolve(), probing: false,
      touchedAt: this.now(),
    });
  }

  /** B-F1/F4：原子预留——串行 preflight + 扣减，超预算返回 null。 */
  reserve(sessionId: string, req: SpendRequest): Promise<Usage | null> {
    const l = this.ledgers.get(sessionId);
    if (!l) return Promise.resolve(null);
    l.touchedAt = this.now(); // R34-C1：活动即续期（pruneIdle 只清闲置超 TTL 的账本）
    return enqueue(l, () => {
      const d = preflight(l.budget, l.usage, req);
      if (d.block) return null;
      const next = consume(l.usage, req);
      if (!next) return null;
      l.usage = next; // 原子提交，无中间态
      return next;
    });
  }

  /** B-F2：探测去重——入队前同步占位，同一时刻仅一个 probe 生效（防状态翻腾）。 */
  probe(sessionId: string): Promise<boolean> {
    const l = this.ledgers.get(sessionId);
    if (!l || l.probing) return Promise.resolve(false);
    l.probing = true; // 同步占位：并发调用在入队前就被挡回
    l.touchedAt = this.now();
    return enqueue(l, () => {
      const next = coolDown(l.circuit, this.now(), l.openedAt, 1000, true);
      l.circuit = next;
      if (next === 'closed') { l.samples = []; l.openedAt = 0; } // B-F3 闭合清窗
      return next === 'closed';
    }).finally(() => { l.probing = false; });
  }

  /** 记录 token-velocity 样本；超阈值跳闸并记录 openedAt（B-F3）。opts 缺省 = 既有口径（0.5 / 100）。 */
  recordVelocity(sessionId: string, samples: number[], opts?: { threshold?: number; highVelocity?: number }): void {
    const l = this.ledgers.get(sessionId);
    if (!l) return;
    l.touchedAt = this.now();
    l.samples = [...samples];
    const state = velocityBreaker(l.samples, opts?.threshold ?? 0.5, opts?.highVelocity ?? 100);
    if (state === 'open' && l.circuit !== 'open') { l.circuit = 'open'; l.openedAt = this.now(); }
  }

  /**
   * R35-C1：每轮 token 用量采样 —— 滑动窗口内高消耗轮次过半即跳闸（token-velocity 熔断接线）。
   * 采样窗 = 最近 TOKEN_VELOCITY_WINDOW 轮；高消耗线 = 会话 token 预算的 10%（≥1）；
   * 不足 TOKEN_VELOCITY_MIN_SAMPLES 个样本不判定（单轮大用量 ≠ 持续高速度）。未签发直接忽略。
   * 跳闸后 `gateFor().circuit = 'open'` → gateway `applyBudgetGate` 拒（BUDGET_DENIED / circuit_open）。
   */
  noteTurnTokens(sessionId: string, tokens: number): void {
    const l = this.ledgers.get(sessionId);
    if (!l) return;
    const window = [...l.samples, tokens].slice(-TOKEN_VELOCITY_WINDOW);
    if (window.length < TOKEN_VELOCITY_MIN_SAMPLES) { l.samples = window; l.touchedAt = this.now(); return; }
    const cap = Number.isFinite(l.budget.tokens) ? l.budget.tokens : 0;
    this.recordVelocity(sessionId, window, { highVelocity: Math.max(1, Math.ceil(cap * TOKEN_VELOCITY_HIGH_RATIO)) });
  }

  /** B-F3：显式清窗（闭合或人工复位时调用）。 */
  clearWindow(sessionId: string): void {
    const l = this.ledgers.get(sessionId);
    if (!l) return;
    l.touchedAt = this.now();
    l.samples = [];
    l.circuit = 'closed';
    l.openedAt = 0;
  }

  /**
   * 手动跳闸（测试/运维用）。
   * R15-C1（P-03）：必须记录跳闸时刻——此前置 openedAt=0 会让下一次 probe 的
   * `now - openedAt < 1000` 恒 false，手动跳闸被立即闭合（无冷却窗）。与 recordVelocity 同口径。
   */
  trip(sessionId: string): void {
    const l = this.ledgers.get(sessionId);
    if (l) { l.circuit = 'open'; l.openedAt = this.now(); l.touchedAt = this.now(); }
  }

  /**
   * R34-C2：执行前原子预扣 —— 执行侧的唯一原子口。
   * `gateway` 的 `applyBudgetGate` 只是 usage 快照预检：同一 4 并发 chunk 内的多条调用
   * 会读到同一快照而同时放行（执行后再结算 = 超发窗口 ≤ 并发批大小）。执行前在权威侧
   * 串行 `reserve` 才能把窗口关死：返回 false = 已签发会话预扣被拒（耗尽 / 超剩余）。
   * 未签发会话 → true（无账本可扣，保持「未签发不拦」的旧语义，不建账本）。
   */
  async reserveForTool(sessionId: string, toolName: string, args: Record<string, unknown>): Promise<boolean> {
    if (!this.ledgers.has(sessionId)) return true;
    return (await this.reserve(sessionId, budgetToSpend(toolName, args))) !== null;
  }

  /**
   * R35-C2：退回一次未执行的预扣（审批拒绝 / 过期 / 中止 / 改参未过审 / 后继缺失等未真跑到的调用）。
   * 串行入队（与 reserve 同链，不破坏原子性），各维夹取到 0 —— 计数器不得为负。
   * 未签发 → null；非法请求 → null（fail-closed 不退款）。
   */
  refund(sessionId: string, req: SpendRequest): Promise<Usage | null> {
    const l = this.ledgers.get(sessionId);
    if (!l) return Promise.resolve(null);
    l.touchedAt = this.now();
    return enqueue(l, () => {
      if (!isValidRequest(req)) return null;
      l.usage = {
        tokens: Math.max(0, l.usage.tokens - req.tokens), costUnits: Math.max(0, l.usage.costUnits - req.costUnits),
        toolCalls: Math.max(0, l.usage.toolCalls - req.toolCalls), elapsedMs: Math.max(0, l.usage.elapsedMs - req.elapsedMs),
      };
      return l.usage;
    });
  }

  /** R35-C2：未执行调用的退款口（与 reserveForTool 对称；无账本 → false 不建账本）。 */
  async refundForTool(sessionId: string, toolName: string, args: Record<string, unknown>): Promise<boolean> {
    if (!this.ledgers.has(sessionId)) return false;
    return (await this.refund(sessionId, budgetToSpend(toolName, args))) !== null;
  }

  /**
   * R34-C1：空闲账本淘汰 —— `ledgers` 是进程内 Map，此前只增不删（长驻进程随会话数
   * 线性增长 = 内存泄漏）。只清「距上次活动超过 maxIdleMs」的账本，活动中的保留；
   * 返回清理条数。fail-closed：maxIdleMs 非有限 / 负数 → 不删（0），宁可留着也不误删。
   */
  pruneIdle(maxIdleMs: number): number {
    if (!Number.isFinite(maxIdleMs) || maxIdleMs < 0) return 0;
    const now = this.now();
    let removed = 0;
    for (const [id, l] of this.ledgers) {
      if (now - l.touchedAt > maxIdleMs) { this.ledgers.delete(id); removed += 1; }
    }
    return removed;
  }

  /** B-F5：委托记账 + 深度上限——从父可用额度扣减，子预算不得放大。 */
  delegateBudget(sessionId: string, childCap: Budget): Budget | null {
    const l = this.ledgers.get(sessionId);
    if (!l || l.depth >= MAX_DEPTH) return null;
    // R12-C6：负数/NaN/小数一律拒绝（此前直接写进父 usage，账本毒化后 reserve 永 null）
    if (!isValidBudget(childCap)) return null;
    const left = remaining(l.budget, l.usage);
    if (childCap.tokens > left.tokens || childCap.costUnits > left.costUnits
      || childCap.toolCalls > left.toolCalls || childCap.wallClockMs > left.wallClockMs) return null;
    l.touchedAt = this.now();
    // 记账：把借出的额度计入父 usage，防同一父被多次借空
    l.usage = {
      tokens: l.usage.tokens + childCap.tokens, costUnits: l.usage.costUnits + childCap.costUnits,
      toolCalls: l.usage.toolCalls + childCap.toolCalls, elapsedMs: l.usage.elapsedMs + childCap.wallClockMs,
    };
    return { ...childCap };
  }

  circuitState(sessionId: string): CircuitState { return this.ledgers.get(sessionId)?.circuit ?? 'closed'; }
  usageOf(sessionId: string): Usage | undefined { return this.ledgers.get(sessionId)?.usage; }
  hasBudget(sessionId: string): boolean { return this.ledgers.has(sessionId); }

  /** 产出某次工具调用的预算叠加上下文；未签发会话返回 undefined。 */
  gateFor(sessionId: string, toolName: string, args: Record<string, unknown>, now = this.now()): BudgetGateContext | undefined {
    const l = this.ledgers.get(sessionId);
    if (!l) return undefined;
    return { budget: l.budget, usage: l.usage, request: budgetToSpend(toolName, args), now, circuit: l.circuit };
  }
}

/** 工具名/参数 → 四维消耗估算（保守默认：1 次调用 + token 走 CJK 口径 estimateTextTokens，上限 4096）。 */
export function budgetToSpend(toolName: string, args: Record<string, unknown>): SpendRequest {
  const n = String(toolName || '');
  const payload = JSON.stringify(args ?? {});
  // R45-C1：token 口径统一走全库 CJK 口径 estimateTextTokens（CJK 1 token/字；ASCII ≈ len/4 不变）。
  // 旧口径 Math.ceil(payload.length / 4) 把中文参数低估 ~4×（与 DEBATE-C5 同因）→ 预算 token 维对中文几乎失效。
  // 上限 4096 保留：单次调用不得一口吃光预算（先夹上限再取整，与旧序一致）。
  const tokens = Math.min(4096, Math.max(1, estimateTextTokens(payload)));
  if (n.startsWith('web.') || n === 'http.request' || n.startsWith('mcp__')) {
    return { tokens, costUnits: 1, toolCalls: 1, elapsedMs: 2000 };
  }
  if (n === 'sys.exec' || n === 'rsi.exec' || n === 'test.run' || n === 'eval.run') {
    return { tokens, costUnits: 1, toolCalls: 1, elapsedMs: 5000 };
  }
  return { tokens, costUnits: 0, toolCalls: 1, elapsedMs: 500 };
}
