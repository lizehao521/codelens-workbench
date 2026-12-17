// SSE 流解析 —— fetch + ReadableStream 手读事件流（spec §11：EventSource 不支持 POST）
// 帧解析/事件路由见 ./sse-frames.ts，连接与空闲看门狗见 ./sse-idle-watchdog.ts。

import type { AgentStreamRequest } from '../types';
import { dispatchSSEFrame, type AgentStreamHandlers } from './sse-frames.js';
export type { AgentStreamHandlers } from './sse-frames.js';
import { createConnectSignal, createIdleWatchdog, type ParseAgentSSEOptions } from './sse-idle-watchdog.js';

/**
 * 建立 Agent SSE 连接：POST /api/v1/agent/stream。
 * 注意：HTTP 层可能返回 4xx/5xx（预检失败），此时 body 不是 SSE 而是 JSON 错误。
 */
export async function openAgentStream(request: AgentStreamRequest, signal: AbortSignal, deviceToken?: string | null): Promise<Response> {
  // FIX(H-SSE idle 超时)：只给「拿响应头」阶段加超时，长流生命周期交给空闲看门狗；
  // 外部 abort 全程透传（含 body 阶段，中止按钮仍有效）。详见 createConnectSignal。
  const connect = createConnectSignal(signal);
  // X2：带设备归属的会话需 X-Device-Token 佐证属主（服务端按 device_token_hash 校验）
  try {
    return await fetch('/api/v1/agent/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(deviceToken ? { 'X-Device-Token': deviceToken } : {}),
      },
      body: JSON.stringify(request),
      signal: connect.signal,
    });
  } finally {
    connect.dispose();
  }
}

/**
 * 解析 SSE 响应体：按 \n\n 分帧，逐帧按 event 名分发到对应 handler。
 * 容错：单帧 JSON 损坏时跳过；未知事件名忽略；流尾残留帧尽力解析。
 */
export async function parseAgentSSE(
  response: Response,
  handlers: AgentStreamHandlers,
  options: ParseAgentSSEOptions = {},
): Promise<void> {
  const body = response.body;
  if (!body) throw new Error('SSE 响应缺少 body');

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  // FIX(H-SSE idle 超时)：看门狗的状态机与超时消息内聚在 sse-idle-watchdog.ts。
  // 连上即开始计时（覆盖「建连后一直不吐字」的半开场景），读到任意字节（含 ':' 心跳行）都重置。
  const watchdog = createIdleWatchdog(reader, options);

  // 帧上限：上游若持续发送不含 \n\n 的字节（协议错误 / 恶意构造），buffer 会无限增长直至 OOM。
  const MAX_FRAME_BYTES = 1 << 20; // 1 MiB
  try {
    watchdog.arm();
    while (true) {
      // 与空闲看门狗竞速：超时 reject 时立刻跳出，不依赖上游/替身是否会兑现 read()。
      const { done, value } = await Promise.race([reader.read(), watchdog.idleAbort]);
      // 看门狗在 read 阻塞期间触发：必须按 NETWORK_ERROR 收尾，绝当成正常结束。
      if (watchdog.isFired()) throw watchdog.timeoutError();
      if (done) break;
      watchdog.arm(); // 任意字节（含 ':' 心跳行）都重置计时
      // 先归一化 CRLF 再分帧：若上游/反代用 \r\n\r\n 分帧，按 '\n\n' 切会一直切不出来，
      // 表现为「流式不吐字、结束时一次性出现」。在追加时整段归并可兼顾跨 chunk 的 \r|\n 边界。
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
      if (buffer.length > MAX_FRAME_BYTES) {
        throw new Error(`SSE 单帧超长（>${MAX_FRAME_BYTES} 字节），已中止读取`);
      }
      let idx = buffer.indexOf('\n\n');
      while (idx !== -1) {
        dispatchSSEFrame(buffer.slice(0, idx), handlers);
        buffer = buffer.slice(idx + 2);
        idx = buffer.indexOf('\n\n');
      }
    }
    // 收尾 flush：{ stream: true } 会把不完整的多字节序列留在解码器内部。若最后一个 chunk
    // 恰好切在 UTF-8 三字节字符（中文）中间，不 flush 就会丢掉末帧 → 末帧 JSON 不完整 →
    // parseEventData 返回 null → 最后一帧被静默丢弃（NEW22 V-03）。
    buffer += decoder.decode();
    const tail = buffer.trim();
    if (tail) dispatchSSEFrame(tail, handlers);
  } finally {
    // 正常结束 / 外部 abort / 看门狗超时 / 业务回调抛错，一律清掉看门狗定时器，避免泄漏
    // （定时器持有 reader/controller 引用，不清会让 Node/vitest 进程迟迟不退出）。
    watchdog.disarm();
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
