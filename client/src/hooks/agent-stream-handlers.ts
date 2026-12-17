/**
 * SSE 事件 → store 的路由表（**不含**流的生命周期）。
 *
 * 拆出去的判据：「一帧到了该写哪个 store」与「这一轮何时开始/结束」是两件事。
 * 混在一个函数里，任何一条事件加字段都要动 300 行的大文件（行数棘轮已判红，见 NEW15 P-05）。
 *
 * 契约（改动必须同时保持）：
 *   1. 除 `onRunReport` 外，所有回调都先过 `accept()`——settled 或非当前句柄的迟到帧一律丢弃；
 *   2. `onRunReport` 故意不过守卫：它是事后补充，紧跟 done/error 到达也可能在 settle 之后，
 *      丢弃它就等于丢掉服务端最后一句真话；
 *   3. 本模块不创建、不中止任何流；中止句柄归 `agent-stream-registry.ts`；
 *   4. 本模块不节流：delta 的 50ms 合并在 hook 内（它持有 ref 与定时器）。
 */

import type { AgentStreamHandlers } from '../services/stream';
import type { ContextNotice, Segment, ToolCallVM } from '../types';
import { createId } from '../lib/format';
import { useApprovalStore } from '../stores/approvalStore';
import { useRunStore } from '../stores/runStore';
import { useServerSessionStore } from '../stores/serverSessionStore';
import { useToolCallStore } from '../stores/toolCallStore';
import { useWarningStore } from '../stores/warningStore';

// 工具调用卡片：把 {type:'tool', callId} 段幂等追加到消息 segments。
// 否则 AssistantSegments 的 tool 组永远为空——SSE 高频工具事件只更新 toolCallStore，
// 若不在此处补充 segment，工具卡不会出现在消息正文里（B-01 / F-01）。
function appendToolSegment(messageId: string, callId: string): void {
  if (!messageId || !callId) return;
  const store = useServerSessionStore.getState();
  const target = store.messages.find((m) => m.id === messageId);
  if (!target) return;
  const segs = target.segments ?? [];
  if (segs.some((s) => s.type === 'tool' && s.callId === callId)) return;
  store.updateLocalMessage(messageId, { segments: [...segs, { type: 'tool', callId }] });
}

/** 一条流在自己的闭包里必须带上的东西（缺一就会出现「旧流写新消息」）。 */
export interface AgentStreamHandlerContext {
  /** 本轮绑定的占位消息 id（不是「当前上下文」）。 */
  messageId: string;
  /** 本轮的帧才处理：settled 或 非当前句柄 → false。 */
  accept: () => boolean;
  /** 本轮开始时刻（applyDone 用它算耗时）。 */
  startedAt: number;
  setError: (error: { code: string; message: string }) => void;
  settle: (status: 'done' | 'error' | 'aborted') => void;
  /** 交回 hook 做 50ms 节流：这里只负责「这一帧有效、文本已拼接」。 */
  appendText: (text: string) => void;
  appendReasoning: (text: string) => void;
}

/** 组装本轮的事件路由表；返回值直接喂给 `parseAgentSSE`。 */
export function createAgentStreamHandlers(ctx: AgentStreamHandlerContext): AgentStreamHandlers {
  const { messageId, accept, startedAt, setError, settle, appendText, appendReasoning } = ctx;

  return {
    onStage: (data) => {
      // 与其余事件同一守卫：done 之后迟到的 stage 帧不得把运行态拉回 running。
      if (!accept()) return;
      // R3：connecting 一到达就进入等待态；后续阶段只更新状态文案与计时基准。
      useRunStore.getState().applyStage(data);
    },
    onMeta: (meta) => {
      if (!accept()) return;
      useRunStore.getState().applyMeta(meta);
    },
    onDelta: (data) => {
      if (!data.text || !accept()) return;
      appendText(data.text);
    },
    onReasoning: (data) => {
      if (!data.text || !accept()) return;
      appendReasoning(data.text);
    },
    onToolCall: (data) => {
      if (!accept()) return;
      useToolCallStore.getState().upsertToolCall(data, messageId, Date.now());
      appendToolSegment(messageId, data.callId);
    },
    onToolProgress: (data) => {
      if (!accept()) return;
      useToolCallStore.getState().setProgress(data);
    },
    onToolResult: (data) => {
      if (!accept()) return;
      useToolCallStore.getState().applyResult(data, Date.now());
    },
    onApproval: (data) => {
      if (!accept()) return;
      useApprovalStore.getState().upsert(data);
      useToolCallStore.getState().attachApproval(data);
    },
    onApprovalDedup: (data) => {
      if (!accept()) return;
      useToolCallStore.getState().applyDedup(data);
    },
    onResultReview: (data: { callId: string; reviewPending: boolean; diff?: ToolCallVM['diff'] }) => {
      if (!accept()) return;
      if (data.reviewPending) useToolCallStore.getState().markReviewPending(data.callId, data.diff);
    },
    onReviewResult: (data) => {
      if (!accept()) return;
      useToolCallStore.getState().setReview(data.callId, data.result);
    },
    onSandboxGrant: (data) => {
      if (!accept()) return;
      useRunStore.getState().setPendingGrant(data);
    },
    onRunReport: (data) => {
      // 汇报是「事后补充」，紧跟 done/error 到达也可能在 settle 之后；
      // 因此不因 settled 丢弃，只写 runStore 展示。
      useRunStore.getState().applyRunReport(data);
    },
    onSlotDegraded: (data) => {
      // 降级帧出现在 run 早期（精炼阶段），正常不会被 settle 丢弃；
      // 但若流已切走（accept=false），写进当前 runStore 会张冠李戴。
      if (!accept()) return;
      useRunStore.getState().applySlotDegraded(data);
    },
    onContextNotice: (data) => {
      if (!accept()) return;
      const notice: ContextNotice = { id: createId('notice'), ...data };
      const store = useServerSessionStore.getState();
      const target = store.messages.find((m) => m.id === messageId);
      if (!target) return;
      const segments: Segment[] = [...(target.segments ?? []), { type: 'notice', notice }];
      store.updateLocalMessage(messageId, { segments });
    },
    onDone: (data) => {
      if (!accept()) return;
      useRunStore.getState().applyDone(data, Date.now() - startedAt);
      settle('done');
      void useServerSessionStore.getState().reconcileAfterRun();
    },
    onWarning: (data) => {
      if (!accept()) return;
      useWarningStore.getState().addWarning(data.text, 'warning');
    },
    onError: (data) => {
      if (!accept()) return;
      setError(data);
      useRunStore.getState().failRun(data);
      settle('error');
    },
  };
}

/*
 * ── 测试运行备注（目的 / 运行方式 / 预期结果）──────────────────────────────
 * 目的：十类事件必须各归其 store，且**迟到帧**不得跨轮污染：
 *        · done 之后再来 stage/delta → 一律丢弃（accept=false）；
 *        · onRunReport 例外，必须仍写入 runStore（它是事后补充）。
 * 运行（仓库根）：`cd client && npm test`；
 *       只跑分流相关：`cd client && npx vitest run src/services/__tests__/stream.test.ts`。
 * 预期：全绿。反证：把 `onStage` 的 `if (!accept()) return;` 删掉，
 *       「done 后迟到 stage 不复活 running」的用例必须转红——不转红说明守卫没被覆盖。
 */