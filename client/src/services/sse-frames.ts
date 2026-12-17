/**
 * Agent SSE 帧解析与事件路由（从 stream.ts 拆出，行为保持不变）。
 * 只做纯分帧 + 形状守卫 + 名字分发，不涉及 HTTP 连接与看门狗。
 */
import type {
  AgentApprovalDedupPayload,
  AgentApprovalPayload,
  AgentContextNoticePayload,
  AgentDeltaPayload,
  AgentDonePayload,
  AgentErrorPayload,
  AgentMetaPayload,
  AgentReasoningPayload,
  AgentSSEEventType,
  AgentStagePayload,
  AgentToolCallPayload,
  AgentToolProgressPayload,
  AgentToolResultPayload,
  ReviewResult,
  RunReport,
  SandboxGrantRequest,
} from '../types';
import type { SlotDegradedPayload } from '../types/orchestration';

export interface AgentStreamHandlers {
  /** R3：运行阶段（connecting / upstream_first_byte / reasoning / content / 终局）。 */
  onStage?: (data: AgentStagePayload) => void;
  onMeta?: (data: AgentMetaPayload) => void;
  onDelta?: (data: AgentDeltaPayload) => void;
  onReasoning?: (data: AgentReasoningPayload) => void;
  onToolCall?: (data: AgentToolCallPayload) => void;
  onToolProgress?: (data: AgentToolProgressPayload) => void;
  onToolResult?: (data: AgentToolResultPayload) => void;
  onApproval?: (data: AgentApprovalPayload) => void;
  /** E：可逆写入第二次起沿用上次授权（不弹卡，仅一行提示）。 */
  onApprovalDedup?: (data: AgentApprovalDedupPayload) => void;
  /** R6：可逆调用已执行，等待复核（reviewPending）。 */
  onResultReview?: (data: { callId: string; reviewPending: boolean }) => void;
  /** R6：独立复核结论（可逆为并行回填，不可逆为执行前同步）。 */
  onReviewResult?: (data: { callId: string; result: ReviewResult }) => void;
  /** 工作区外首次访问，需要用户按目录授权。 */
  onSandboxGrant?: (data: SandboxGrantRequest) => void;
  /** RunState 汇报卡（仅「有实质变化」或 everyRun 时下发）。 */
  onRunReport?: (data: RunReport) => void;
  onContextNotice?: (data: AgentContextNoticePayload) => void;
  onDone?: (data: AgentDonePayload) => void;
  onError?: (data: AgentErrorPayload) => void;
  /** 警告事件（ReAct 解析警告、工具参数校验失败等）；A：槽位降级（不含密钥）。 */
  onWarning?: (data: { text: string }) => void; onSlotDegraded?: (data: SlotDegradedPayload) => void;
}

/** 事件名 → 载荷类型映射（未知事件名走不到这里，直接忽略） */
type PayloadOf<T extends AgentSSEEventType> = T extends 'stage'
  ? AgentStagePayload
  : T extends 'meta'
  ? AgentMetaPayload
  : T extends 'delta'
    ? AgentDeltaPayload
    : T extends 'reasoning'
      ? AgentReasoningPayload
      : T extends 'tool_call'
        ? AgentToolCallPayload
        : T extends 'tool_progress'
          ? AgentToolProgressPayload
          : T extends 'tool_result'
            ? AgentToolResultPayload
            : T extends 'tool_approval_required'
              ? AgentApprovalPayload
              : T extends 'approval_dedup'
                ? AgentApprovalDedupPayload
                : T extends 'result_review'
                ? { callId: string; reviewPending: boolean }
                : T extends 'review_result'
                  ? { callId: string; result: ReviewResult }
                  : T extends 'sandbox_grant_required'
                    ? SandboxGrantRequest
                    : T extends 'run_report'
                      ? RunReport
                      : T extends 'context_notice'
                        ? AgentContextNoticePayload
                        : T extends 'done'
                          ? AgentDonePayload
                          : T extends 'warning' ? { text: string }
                          : T extends 'slot_degraded' ? SlotDegradedPayload
                            : AgentErrorPayload;

function parseEventData(raw: string): unknown | null {
  const dataLines: string[] = [];
  for (const line of raw.split('\n')) {
    if (line.startsWith(':')) continue; // 注释/心跳行
    if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).replace(/^ /, ''));
    }
  }
  if (dataLines.length === 0) return null;
  try {
    return JSON.parse(dataLines.join('\n'));
  } catch {
    return null;
  }
}

const EVENT_NAMES: AgentSSEEventType[] = [
  'stage',
  'meta',
  'delta',
  'reasoning',
  'tool_call',
  'tool_progress',
  'tool_result',
  'tool_approval_required',
  'approval_dedup',
  'result_review',
  'review_result',
  'sandbox_grant_required',
  'run_report',
  'context_notice',
  'done',
  'error',
  'warning', 'slot_degraded',
];

/**
 * FIX: M-21 — 轻量形状守卫：畸形帧（缺必填字段）在此拦截，不把 undefined 喂给下游 handler。
 * 至少覆盖 tool_call 的 callId/name/arguments；其余事件做最低限度的存在性检查。
 */
function isWellFormed(key: AgentSSEEventType, data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const record = data as Record<string, unknown>;
  switch (key) {
    case 'tool_call':
      return (
        typeof record.callId === 'string' && record.callId.length > 0 &&
        typeof record.name === 'string' && record.name.length > 0 &&
        (typeof record.arguments === 'object' && record.arguments !== null || typeof record.arguments === 'string')
      );
    case 'tool_progress':
    case 'tool_result':
    case 'tool_approval_required':
    case 'approval_dedup':
    case 'result_review':
    case 'review_result':
      return typeof record.callId === 'string' && record.callId.length > 0;
    case 'delta':
    case 'reasoning':
      return typeof record.text === 'string';
    default:
      return true; // 未知/低风险事件不做必填校验，交由 handler 自行处理
  }
}

/** 把一帧原始 SSE 文本按 event 名分发到对应 handler（容错：JSON 损坏/未知事件名/畸形帧都跳过）。 */
export function dispatchSSEFrame(rawFrame: string, handlers: AgentStreamHandlers): void {
  const normalized = rawFrame.replace(/\r\n/g, '\n');
  let eventName = 'message';
  for (const line of normalized.split('\n')) {
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim();
      break;
    }
  }
  if (!EVENT_NAMES.includes(eventName as AgentSSEEventType)) return;
  const data = parseEventData(normalized);
  if (data === null) return;
  const key = eventName as AgentSSEEventType;
  // FIX: M-21 — 形状守卫：畸形帧在此拦截，不把 undefined 喂给 handler。
  if (!isWellFormed(key, data)) return;
  switch (key) {
    case 'stage':
      handlers.onStage?.(data as PayloadOf<'stage'>);
      break;
    case 'meta':
      handlers.onMeta?.(data as PayloadOf<'meta'>);
      break;
    case 'delta':
      handlers.onDelta?.(data as PayloadOf<'delta'>);
      break;
    case 'reasoning':
      handlers.onReasoning?.(data as PayloadOf<'reasoning'>);
      break;
    case 'tool_call':
      handlers.onToolCall?.(data as PayloadOf<'tool_call'>);
      break;
    case 'tool_progress':
      handlers.onToolProgress?.(data as PayloadOf<'tool_progress'>);
      break;
    case 'tool_result':
      handlers.onToolResult?.(data as PayloadOf<'tool_result'>);
      break;
    case 'tool_approval_required':
      handlers.onApproval?.(data as PayloadOf<'tool_approval_required'>);
      break;
    case 'approval_dedup':
      handlers.onApprovalDedup?.(data as PayloadOf<'approval_dedup'>);
      break;
    case 'result_review':
      handlers.onResultReview?.(data as PayloadOf<'result_review'>);
      break;
    case 'review_result':
      handlers.onReviewResult?.(data as PayloadOf<'review_result'>);
      break;
    case 'sandbox_grant_required':
      handlers.onSandboxGrant?.(data as PayloadOf<'sandbox_grant_required'>);
      break;
    case 'run_report':
      handlers.onRunReport?.(data as PayloadOf<'run_report'>);
      break;
    case 'context_notice':
      handlers.onContextNotice?.(data as PayloadOf<'context_notice'>);
      break;
    case 'done':
      handlers.onDone?.(data as PayloadOf<'done'>);
      break;
    case 'error':
      handlers.onError?.(data as PayloadOf<'error'>);
      break;
    case 'warning':
      handlers.onWarning?.(data as PayloadOf<'warning'>);
      break;
    case 'slot_degraded': handlers.onSlotDegraded?.(data as PayloadOf<'slot_degraded'>); break;
  }
}
