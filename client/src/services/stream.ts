// SSE 流解析 —— fetch + ReadableStream 手读事件流（spec §11：EventSource 不支持 POST）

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
  AgentStreamRequest,
  AgentToolCallPayload,
  AgentToolProgressPayload,
  AgentToolResultPayload,
  ReviewResult,
  RunReport,
  SandboxGrantRequest,
} from '../types';
import type { SlotDegradedPayload } from '../types/orchestration';

/**
 * 建立 Agent SSE 连接：POST /api/v1/agent/stream。
 * 注意：HTTP 层可能返回 4xx/5xx（预检失败），此时 body 不是 SSE 而是 JSON 错误。
 */
export async function openAgentStream(request: AgentStreamRequest, signal: AbortSignal, deviceToken?: string | null): Promise<Response> {
  // X2：带设备归属的会话需 X-Device-Token 佐证属主（服务端按 device_token_hash 校验）
  return fetch('/api/v1/agent/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(deviceToken ? { 'X-Device-Token': deviceToken } : {}),
    },
    body: JSON.stringify(request),
    signal,
  });
}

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

/**
 * 解析 SSE 响应体：按 \n\n 分帧，逐帧按 event 名分发到对应 handler。
 * 容错：单帧 JSON 损坏时跳过；未知事件名忽略；流尾残留帧尽力解析。
 */
export async function parseAgentSSE(response: Response, handlers: AgentStreamHandlers): Promise<void> {
  const body = response.body;
  if (!body) throw new Error('SSE 响应缺少 body');

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatch = (rawFrame: string): void => {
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
  };

  // 帧上限：上游若持续发送不含 \n\n 的字节（协议错误 / 恶意构造），buffer 会无限增长直至 OOM。
  const MAX_FRAME_BYTES = 1 << 20; // 1 MiB
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      // 先归一化 CRLF 再分帧：若上游/反代用 \r\n\r\n 分帧，按 '\n\n' 切会一直切不出来，
      // 表现为「流式不吐字、结束时一次性出现」。在追加时整段归并可兼顾跨 chunk 的 \r|\n 边界。
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
      if (buffer.length > MAX_FRAME_BYTES) {
        throw new Error(`SSE 单帧超长（>${MAX_FRAME_BYTES} 字节），已中止读取`);
      }
      let idx = buffer.indexOf('\n\n');
      while (idx !== -1) {
        dispatch(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 2);
        idx = buffer.indexOf('\n\n');
      }
    }
    // 收尾 flush：{ stream: true } 会把不完整的多字节序列留在解码器内部。若最后一个 chunk
    // 恰好切在 UTF-8 三字节字符（中文）中间，不 flush 就会丢掉末帧 → 末帧 JSON 不完整 →
    // parseEventData 返回 null → 最后一帧被静默丢弃（NEW22 V-03）。
    buffer += decoder.decode();
    const tail = buffer.trim();
    if (tail) dispatch(tail);
  } finally {
    // 无论 dispatch 里的业务回调是否抛错，都必须释放 reader 锁并取消底层流：否则连接不关闭，
    // HTTP/1.1 同源 6 条并发额度被逐步占满，后续请求全部排队（NEW22 V-01）。
    try {
      await reader.cancel();
    } catch {
      /* 流已关闭 */
    }
    // 可选调用：真实 ReadableStreamDefaultReader 必有 releaseLock，但测试替身/旧 polyfill 可能没有。
    // 不删这行——真实环境里不释放锁会让连接一直占着；也不改测试夹具（tests/ 属人所有）。
    reader.releaseLock?.();
  }
}

/*
 * 已移除（RSI 审查 NEW22 V-14）：本文件曾有一份 `abortAgentRun`——
 *   · 无超时（服务端不响应时 await 永久挂起并占住一条连接）；
 *   · `.catch(() => undefined)` 把 4xx/5xx 与网络错误一起吞掉，调用方无法区分
 *     「服务端已停」与「服务端还在烧 token」；
 *   · 返回 `Promise<void>`，没有任何回执。
 * 它与 `services/api-agent.ts:10` 的同名实现重复，且**不在 `services/api.ts` 的 barrel 里**
 * —— 全仓无人 import，是死代码。活的那份走 `send()`，自带 60s 超时与 ApiError 归一化。
 * 保留本注释是为了让「这里曾经有一份劣化副本」成为可检索的证据，而不是无声消失。
 */
