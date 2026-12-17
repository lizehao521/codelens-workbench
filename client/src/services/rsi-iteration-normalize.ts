// RSI 自我迭代列表的运行时形状归一化（自 api-rsi.ts 拆出）。
//
// 为什么独立成文件：api-rsi.ts 受单文件行数棘轮约束（file-size-baseline.json ceiling=519），
// 「形状校验/降级」是一块内聚的纯逻辑，抽离后 api-rsi.ts 净减约 70 行回到 ceiling 内，
// 同时让这块防御逻辑可独立单测。类型用 import type 引入，编译期擦除，无运行时循环依赖。

import type {
  RsiIterationList,
  RsiIterationRecord,
  RsiVerdictState,
} from './api-rsi';

/**
 * FIX(H-形状断言只验顶层)：把单条迭代记录归一化为「消费方永远可安全解引用」的形状。
 * 旧实现 `raw as RsiIterationList` 只验 items 存在，item 内部缺 result / criteria 非数组时，
 * 面板直接 `item.result.decision`、`item.result.criteria.length` 会 TypeError；该面板无 error
 * boundary 且 8s 轮询，一处半截下发即整体白屏。参照 api-rsi.ts 中 mapEvalData 的口径逐项降级：
 * 数组缺 → []、标量缺 → 中性值（不伪造结论），保证每个 item 形状完整。
 */
export function mapRsiIterationRecord(raw: unknown): RsiIterationRecord {
  const row = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const result = (row.result && typeof row.result === 'object' && !Array.isArray(row.result) ? row.result : {}) as Record<string, unknown>;
  const criteria = Array.isArray(result.criteria)
    ? result.criteria.map((c) => {
        const cr = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
        return {
          id: typeof cr.id === 'string' ? cr.id : '',
          name: typeof cr.name === 'string' ? cr.name : '',
          threshold: typeof cr.threshold === 'string' ? cr.threshold : '',
          actual: typeof cr.actual === 'string' ? cr.actual : '',
          status: (cr.status === 'pass' || cr.status === 'fail' || cr.status === 'unexec' ? cr.status : 'unexec') as 'pass' | 'fail' | 'unexec',
          onFail: typeof cr.onFail === 'string' ? cr.onFail : null,
        };
      })
    : [];
  const rollbackReasons = Array.isArray(result.rollbackReasons)
    ? result.rollbackReasons.filter((r): r is string => typeof r === 'string')
    : [];
  return {
    id: typeof row.id === 'string' ? row.id : '',
    task: typeof row.task === 'string' ? row.task : '',
    at: typeof row.at === 'string' ? row.at : '',
    attempt: typeof row.attempt === 'number' && Number.isFinite(row.attempt) ? row.attempt : 0,
    verdict: (typeof row.verdict === 'string' ? row.verdict : '') as RsiVerdictState,
    domain: typeof row.domain === 'string' ? row.domain : '',
    trigger: typeof row.trigger === 'string' ? row.trigger : '',
    version: typeof row.version === 'string' ? row.version : null,
    raw: row.raw && typeof row.raw === 'object' && !Array.isArray(row.raw) ? (row.raw as Record<string, unknown>) : {},
    result: {
      // 缺 decision 用空串（未知值由消费方 decisionTone/decisionLabel 降级为 muted），
      // 不填 continue/halt 之类的具体结论——那会把「没有数据」伪装成「已判定」。
      decision: (typeof result.decision === 'string' ? result.decision : '') as RsiIterationRecord['result']['decision'],
      headline: typeof result.headline === 'string' ? result.headline : '',
      criteria,
      rollbackReasons,
      // confidence 缺失/非数保留 NaN 语义：消费方有 Number.isFinite 守卫显示「—」，
      // 既不伪造 0 分，也维持 RsiIterationRecord.result.confidence 的 number 类型不变。
      confidence: typeof result.confidence === 'number' ? result.confidence : Number.NaN,
    },
  };
}

/**
 * FIX(H-形状断言只验顶层)：逐项归一化 item.result / criteria[] / rollbackReasons[] / confidence。
 * summary.byDecision 同样被消费方 Object.entries 直接遍历，半截时一并按 {} 降级，避免白屏。
 *
 * @param raw 已解析的 JSON（调用方负责确认 items[] 存在）
 */
export function normalizeRsiIterationList(raw: Record<string, unknown>): RsiIterationList {
  const summary = raw.summary && typeof raw.summary === 'object' && !Array.isArray(raw.summary) ? raw.summary : {};
  const summaryRow = summary as Record<string, unknown>;
  const byDecision = summaryRow.byDecision && typeof summaryRow.byDecision === 'object' && !Array.isArray(summaryRow.byDecision)
    ? (summaryRow.byDecision as Record<string, number>) : {};
  const byDomain = summaryRow.byDomain && typeof summaryRow.byDomain === 'object' && !Array.isArray(summaryRow.byDomain)
    ? (summaryRow.byDomain as Record<string, number>) : {};
  return {
    items: (raw.items as unknown[]).map(mapRsiIterationRecord),
    summary: {
      total: typeof summaryRow.total === 'number' && Number.isFinite(summaryRow.total) ? summaryRow.total : 0,
      byDecision,
      byDomain,
      attention: typeof summaryRow.attention === 'number' && Number.isFinite(summaryRow.attention) ? summaryRow.attention : 0,
    },
    domains: Array.isArray(raw.domains) ? (raw.domains as RsiIterationList['domains']) : [],
    ...(typeof raw.model === 'string' ? { model: raw.model } : {}),
    ...(typeof raw.serverTime === 'string' ? { serverTime: raw.serverTime } : {}),
  };
}
