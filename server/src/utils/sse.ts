/** SSE writing helpers. Server side only; the browser client lives in client/. */

import type { Response } from 'express';
import type { SseEventName } from '../types/index.js';

const HEARTBEAT_MS = 15000;

/** Set the headers required for an SSE stream. */
export function setSSEHeaders(res: Response): void {
  res.status(200).set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
}

/** Write one SSE frame: `event: <name>` + `data: <json>` + blank line. */
export function sendSSEEvent(res: Response, event: SseEventName, data: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  let json: string;
  try {
    json = JSON.stringify(data) ?? 'null';
  } catch {
    // BigInt / 循环引用等无法序列化：不能把异常抛回 Runner（会中断整个 run），
    // 降级成 null 帧，客户端至少能按事件名继续推进。
    json = 'null';
  }
  // 一帧一次性写：原先分两次 write（event: 一次、data: 一次），若第二次抛错，
  // 半帧已经出网 —— 客户端会把下一帧的 data 接到这半帧上，拼出不可解析的事件。
  // 单次写把「半帧」从可能性里删掉，字节与两次写完全一致。
  const frame = `event: ${event}\ndata: ${json}\n\n`;
  try {
    res.write(frame);
  } catch {
    /* 连接已断开：由心跳/关闭逻辑清理 */
  }
}

/**
 * Start a periodic heartbeat to keep proxies from closing idle streams.
 * Returns a stop function; call it when the stream ends.
 */
export function startSSEHeartbeat(res: Response): () => void {
  const timer = setInterval(() => {
    try {
      if (!res.writableEnded && !res.destroyed) res.write(': ping\n\n');
    } catch {
      // 连接已断：停止心跳，避免每个周期都抛一次。
      clearInterval(timer);
    }
  }, HEARTBEAT_MS);
  timer.unref();
  return () => clearInterval(timer);
}

/** End the SSE stream. */
export function endSSE(res: Response): void {
  if (!res.writableEnded) res.end();
}
/*
 * ── 测试运行备注（目的 / 运行方式 / 预期结果）────────────────────────────────
 * 1. 测试目的：钉住 SSE 帧的**字节契约**与**降级契约** ——
 *    (a) 一帧 = `event: <name>\n` + `data: <json>\n\n`，且**只调用一次 write**
 *        （两次 write 会在第二次抛错时留下半帧，客户端把它与下一帧拼成不可解析事件）；
 *    (b) `res.destroyed` / `writableEnded` 时**不写**（连接已断不该再产字节）；
 *    (c) `JSON.stringify` 失败（BigInt / 环状引用）→ 帧体降级成 `null`，不把异常抛回 Runner。
 * 2. 运行方式（仓库根；不需要起服务，用一个假 res 收字节即可）：
 *      cd server && node --experimental-strip-types --input-type=module -e "
 *        const m = await import('./src/utils/sse.ts');
 *        const out = []; const mk = (o) => ({ writableEnded:false, destroyed:false,
 *          write: (s) => { out.push(s); return true; }, ...o });
 *        m.sendSSEEvent(mk({}), 'message', { a: 1 });
 *        m.sendSSEEvent(mk({ destroyed: true }), 'message', { a: 1 });
 *        m.sendSSEEvent(mk({}), 'err', { big: 1n });
 *        console.log(out.length, JSON.stringify(out));"
 * 3. 预期结果（本轮实测）：
 *    - `out.length === 2`（第 2 次调用因 destroyed 被跳过）；
 *    - `out[0] === "event: message\ndata: {\"a\":1}\n\n"`（单次 write，字节与旧两次写一致）；
 *    - `out[1] === "event: err\ndata: null\n\n"`（BigInt 降级为 null 而非抛错）。
 * 4. 反向校验：把 frame 拆回两次 `res.write` 后，第 1 条断言（`out.length === 2`）会变成 3 —— 变红即判据有效。
 */