/**
 * 治理启用入口（R32-C1 · D-02 最小可行启用）。
 *
 * D-02 原状：`ContractAuthority` 已在 runtime 实例化、`gateFor()` 也在 gateway 三处
 * 调用点接好，但 `issueRoot` 无生产调用方 → 未签契约会话 `gateFor()` 恒 undefined
 * → 契约闸默认休眠（写了没人用）。
 *
 * 本模块只做一件事：按开关（默认关）在 run 装配期为会话签发/续签根契约。
 *  - 开关 `GOVERNANCE_GATE_ENABLED` 默认空=false → 不签发 → 行为与改造前逐字不变；
 *  - 开启后根契约 = 全部 KNOWN_CAPABILITIES + 全约束 `**`（默认允许，高危由契约 ask
 *    升级为人工审批档，见 contract-gate 的 ask 对齐）。
 */
import { config } from '../../config/env.js';
import type { ContractAuthority } from './contract-authority.js';
import type { Budget } from './budget-guard.js';
import type { BudgetAuthority } from './budget-authority.js';

/**
 * 会话级默认预算（R33-C1 · D-02 预算面）：仅开关开启时签发；保守宽松（正常会话远达不到）。
 * 估算口径同 `budgetToSpend`（tokens 按参数负载粗估、elapsedMs 按工具类别估）。
 */
export const DEFAULT_SESSION_BUDGET: Budget = {
  tokens: 1_000_000,
  costUnits: 1_000,
  toolCalls: 1_000,
  wallClockMs: 3_600_000,
};

/**
 * 预算账本空闲 TTL（R34-C1）：与契约 24h 过期同口径。`ensureSessionBudget` 开启时
 * 顺带 `pruneIdle(TTL)` 淘汰闲置账本（长驻进程 `ledgers` Map 不再只增不减）；
 * 超过 24h 无任何活动的会话视为新窗口，下次 run 重新签发（用量从 0 起）。
 */
export const BUDGET_LEDGER_IDLE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * 按开关为会话签发默认预算账本（R33-C1；R34-C1 顺带淘汰空闲账本）。
 * 幂等：已有账本直接复用（不重置已用——否则预算可被无限刷新）；撤销/清理不在此处。
 * @returns true = 本次会话确有预算账本（新签 / 已有）；false = 开关关 / 无权威。
 */
export function ensureSessionBudget(
  budgetAuthority: BudgetAuthority | undefined,
  sessionId: string,
  enabled: boolean = config.governanceBudgetEnabled,
): boolean {
  if (!enabled || !budgetAuthority) return false;
  budgetAuthority.pruneIdle(BUDGET_LEDGER_IDLE_TTL_MS); // R34-C1：生产调用点（每次 run 装配）
  if (budgetAuthority.hasBudget(sessionId)) {
    // R35-C1：熔断 open 时在装配期探一次（冷却后闭合；仍在冷却 / 仍高消耗保持 open）。
    if (budgetAuthority.circuitState(sessionId) === 'open') void budgetAuthority.probe(sessionId);
    return true;
  }
  budgetAuthority.issueBudget(sessionId, DEFAULT_SESSION_BUDGET);
  return true;
}

/**
 * 按开关为会话签发/续签根契约。
 * @returns true = 本次确实持有有效根契约（新签 / 复用）；false = 开关关 / 无权威 / 已被撤销。
 */
export function ensureSessionGovernance(
  contractAuthority: ContractAuthority | undefined,
  sessionId: string,
  enabled: boolean = config.governanceGateEnabled,
): boolean {
  if (!enabled || !contractAuthority) return false;
  return contractAuthority.ensureRoot(sessionId) !== null;
}
