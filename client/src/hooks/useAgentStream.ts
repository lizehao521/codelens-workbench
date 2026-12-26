// Agent SSE 编排 hook —— 十事件分流到四个 store
// 纪律（spec §6 / 性能）：delta 50ms 节流合并落段；工具四事件只改 toolCallStore 单卡引用；
// 审批只进 approvalStore；done/error 收尾后 reconcile 以服务端权威数据为准。
//
// ── 本轮重构（RSI-NEW11）：把「谁是当前这一轮」变成显式判据 ──────────────
// 旧实现的问题不是某一行写错，而是**没有「本轮」这个概念**：
//   · `ctxRef` / `settledRef` / `activeController` 都是全局单值；
//   · 第二次 `start()` 直接覆盖它们，旧流的 `finally` 又无条件清空 ——
//     于是新流的中止句柄被旧流清掉（中止按钮失效），
//   · 旧流的回调每次现读 `ctxRef.current.messageId`，把旧事件写进新消息（串台）。
// 现在：每一轮在 `start()` 内有自己的 `myCtx` 与 `settled`，回调一律
// `if (settled || !isCurrent()) return`；`finally` 只清理**自己**仍是当前句柄时，
// 并把收尾动作绑到自己的 `myCtx`，不会落到别的消息上。
//
// 测试备注（目的 / 运行方式 / 预期结果）：
//   目的：1) 切会话/连发两次时，旧流不得把 delta、工具卡、通知写进新消息；
//         2) 旧流收尾不得清掉新流的 AbortController（`abortActiveRun()` 仍返回 true）；
//         3) `done` 之后迟到的 `stage` 帧不得把运行态拉回 running；
//         4) 卸载后不再有 flush 定时器回调。
//   方式：`cd client && npm test`（含 SSE 解析与 store 分流用例）；
//         手工回归：一次运行中点两次发送 + 中途点中止，观察消息不串、中止按钮可用。
//   预期：全绿；手工回归里旧消息标 aborted、新消息只含自己的内容。

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentStreamRequest, Segment, SessionMessageRow } from '../types';
import { openAgentStream, parseAgentSSE } from '../services/stream';
import { useServerSessionStore } from '../stores/serverSessionStore';
import { useRunStore } from '../stores/runStore';
import { createAgentStreamHandlers } from './agent-stream-handlers';
import { abortActiveRun, isRunActive, registerActiveController } from './agent-stream-registry';

// 对外契约不变：SessionSidebar 仍从本文件导入 `abortActiveRun`（实现已搬到 registry）。
export { abortActiveRun, isRunActive };

const FLUSH_INTERVAL = 50;

export interface AgentRunContext {
  /** 已本地插入的 assistant 占位消息 id */
  messageId: string;
}

export function useAgentStream() {
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const ctxRef = useRef<AgentRunContext | null>(null);
  const pendingTextRef = useRef('');
  const pendingReasoningRef = useRef('');
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback((): void => {
    if (flushTimerRef.current !== null) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const ctx = ctxRef.current;
    if (!ctx) return;
    const store = useServerSessionStore.getState();
    const target = store.messages.find((m) => m.id === ctx.messageId);
    if (!target) return;

    const text = pendingTextRef.current;
    const reasoning = pendingReasoningRef.current;
    if (!text && !reasoning) return;
    pendingTextRef.current = '';
    pendingReasoningRef.current = '';

    const segments: Segment[] = (target.segments ?? []).map((seg) => ({ ...seg }));
    if (text) {
      const last = segments[segments.length - 1];
      if (last && last.type === 'text') last.text += text;
      else segments.push({ type: 'text', text });
    }
    // 推理文本按帧累加：每次 flush 只带增量，若直接覆盖会让「已思考的部分」每 50ms 被冲掉。
    const nextReasoning = reasoning ? `${target.reasoningText ?? ''}${reasoning}` : undefined;
    store.updateLocalMessage(ctx.messageId, {
      segments,
      ...(nextReasoning !== undefined ? { reasoningText: nextReasoning } : {}),
    } as Partial<SessionMessageRow>);
  }, []);

  const scheduleFlush = useCallback((): void => {
    if (flushTimerRef.current !== null) return;
    flushTimerRef.current = setTimeout(() => {
      flushTimerRef.current = null;
      flush();
    }, FLUSH_INTERVAL);
  }, [flush]);

  // 卸载即停定时器：否则组件已经不在树上，50ms 后还会跑一次 flush 写 store。
  useEffect(
    () => () => {
      if (flushTimerRef.current !== null) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
    },
    [],
  );

  const abort = useCallback((): void => {
    controllerRef.current?.abort();
  }, []);

  const start = useCallback(
    async (request: AgentStreamRequest, ctx: AgentRunContext): Promise<void> => {
      // 重入：先把上一轮中止。它的收尾会认自己不是当前句柄而跳过全局清理，
      // 因此不会清掉下面这行刚装上的新句柄。
      controllerRef.current?.abort();

      const controller = new AbortController();
      const myCtx = ctx;
      const startedAt = Date.now();
      let settled = false;
      // FIX(H-SSE idle 超时)：看门狗会 abort 本轮 controller，catch 里要先据此判 NETWORK_ERROR，
      // 否则会被通用的 `signal.aborted` 分支误当成「用户主动中止」而静默收尾。
      let idleTimedOut = false;
      const isCurrent = (): boolean => controllerRef.current === controller;

      controllerRef.current = controller;
      registerActiveController(controller);
      ctxRef.current = myCtx;
      pendingTextRef.current = '';
      pendingReasoningRef.current = '';
      setError(null);
      useRunStore.getState().beginRun();

      const settle = (status: 'done' | 'error' | 'aborted'): void => {
        flush();
        useServerSessionStore.getState().updateLocalMessage(myCtx.messageId, { status });
        settled = true;
      };
      /** 本轮的帧才处理：上一轮的迟到帧（中止后仍在管线里的）一律丢弃。 */
      const accept = (): boolean => !settled && isCurrent();

      try {
        const res = await openAgentStream(request, controller.signal, useServerSessionStore.getState().deviceToken);

        if (!res.ok) {
          let code = `HTTP_${res.status}`;
          let message = `请求失败（HTTP ${res.status}）`;
          try {
            const data = (await res.json()) as { error?: { code?: string; message?: string } };
            if (data.error?.code) code = data.error.code;
            if (data.error?.message) message = data.error.message;
          } catch (err) {
            // 非 JSON 错误响应：保留 HTTP_<status> 默认文案；留痕便于定位网关/代理异常页。
            console.warn('[agent-stream] 错误响应体非 JSON，使用默认错误文案:', err instanceof Error ? err.message : err);
          }
          const payload = { code, message };
          setError(payload);
          useRunStore.getState().failRun(payload);
          settle('error');
          return;
        }

        await parseAgentSSE(
          res,
          createAgentStreamHandlers({
            messageId: myCtx.messageId,
            accept,
            startedAt,
            setError,
            settle,
            appendText: (text) => {
              pendingTextRef.current += text;
              scheduleFlush();
            },
            appendReasoning: (text) => {
              pendingReasoningRef.current += text;
              scheduleFlush();
            },
          }),
          // 空闲看门狗：120s 无字节（含心跳）即 abort，并标记为 NETWORK_ERROR 收尾。
          {
            controller,
            onIdleTimeout: () => {
              idleTimedOut = true;
            },
          },
        );

        // 流自然结束但既无 done 也无 error 帧
        if (!settled) {
          if (controller.signal.aborted) {
            settle('aborted');
            // 被新一轮顶替时 isCurrent() 为假：新轮的 beginRun 状态不能被旧轮清掉。
            if (isCurrent()) useRunStore.getState().reset();
          } else {
            const payload = { code: 'NETWORK_ERROR', message: '流式响应异常中断，请重试' };
            setError(payload);
            useRunStore.getState().failRun(payload);
            settle('error');
          }
        }
      } catch (err) {
        if (!settled && idleTimedOut) {
          // 看门狗超时虽也 abort 了 controller，但语义是「上游半开/网络故障」，不是用户中止：
          // 必须显示错误并 failRun，否则 runStore 只 reset，用户看不到任何异常。
          const payload = { code: 'NETWORK_ERROR', message: '连接空闲超时（上游长时间无响应），已中断本次运行。' };
          setError(payload);
          useRunStore.getState().failRun(payload);
          settle('error');
        } else if (controller.signal.aborted) {
          if (!settled) settle('aborted');
          if (isCurrent()) useRunStore.getState().reset();
        } else if (!settled) {
          const message = err instanceof Error ? err.message : '网络请求失败';
          const payload = { code: 'NETWORK_ERROR', message };
          setError(payload);
          useRunStore.getState().failRun(payload);
          settle('error');
        }
      } finally {
        // 只清理自己：旧流的 finally 若跑在新 start() 之后，绝不能把新句柄置空。
        if (isCurrent()) {
          controllerRef.current = null;
          registerActiveController(null);
        }
      }
    },
    [flush, scheduleFlush],
  );

  const clearError = useCallback((): void => {
    setError(null);
    useRunStore.getState().reset();
  }, []);

  return { error, start, abort, clearError };
}/*
 * ── 测试运行备注（RSI 审查 NEW15：文件拆分后的回归锚）──────────────────────
 * 变更：本文件原先 326 行，越过 `check:file-size` 的 300 行上限（且不在豁免清单），
 *       使 `npm run check:file-size` 与 `test:acceptance` 长期为红。拆分后：
 *       · 事件 → store 的路由表 → `agent-stream-handlers.ts`
 *       · 当前轮 AbortController 注册表 → `agent-stream-registry.ts`
 *       本文件只剩「流的生命周期 + 50ms 节流」，对外仍导出 `abortActiveRun/isRunActive`。
 * 测试目的：
 *   1. 拆分不得改变对外契约：SessionSidebar 的 `abortActiveRun()` 仍能中止当前流；
 *   2. 旧流收尾不得摘掉新流句柄（NEW11 的 isCurrent() 门控仍在 finally 里）；
 *   3. 迟到帧仍被 accept() 丢弃，onRunReport 仍不过守卫。
 * 运行方式（仓库根）：
 *   cd client && npm test                       // 全量（本机实测见下）
 *   cd client && npx vitest run tests/reasoning-stream.test.ts tests/agent-workbench.mount.test.ts
 *   cd client && npm run check:file-size        // 棘轮：必须 0 越线
 * 预期结果（本轮实测）：
 *   · `tests/reasoning-stream.test.ts` 5/5、`tests/agent-workbench.mount.test.ts` 3/3；
 *   · `client` 的 `tsc --noEmit` 0 错误；
 *   · `check:file-size`：960 文件 / 0 越线（拆分前是 1 越线）。
 * 反证：把 finally 里的 `if (isCurrent())` 去掉，「旧流不清新句柄」的用例应转红。
 */