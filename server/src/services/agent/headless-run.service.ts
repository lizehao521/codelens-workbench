/**
 * 可编程调用的 agent run 入口（服务端自发触发用：A 例行任务 / B 工作提案 approve）。
 *
 * 为什么不复制主循环：主循环（AgentLoopService.run）是唯一实现，SSE 只是它的出站口。
 * 主动型 run 没有 HTTP 客户端在读流，于是给它一个**只收字节的假 Response**，
 * SseWriter 照常把帧写进去（同一条路径、同一套体积闸），我们事后从帧里读结论。
 * 这样「用户点发送」与「定时器触发」走的是同一段代码，不会各自长出一套逻辑。
 *
 * 结论判定：loop.run 抛错 → ok=false；流里出现 `event: error` 帧 → ok=false（带 message）。
 */

import type { Response } from 'express';
import type { AgentLoopService, AgentRunRequest } from './agent-loop.service.js';
import { SseWriter } from './sse-writer.js';

export interface HeadlessRunResult {
  ok: boolean;
  error?: string;
  /** 本次 run 写出的帧数（诊断用，不影响语义）。 */
  frames: number;
}

/**
 * 假 Response：只实现 SseWriter / utils/sse.ts 真正会碰到的成员
 * （status/set/write/end/on/off + writableEnded/destroyed）。
 */
export function createHeadlessResponse(): { res: Response; frames: string[] } {
  const frames: string[] = [];
  const res = {
    writableEnded: false,
    destroyed: false,
    status(_code: number): unknown {
      return res;
    },
    set(_headers: Record<string, string>): unknown {
      return res;
    },
    write(chunk: string): boolean {
      frames.push(String(chunk));
      return true;
    },
    end(): void {
      res.writableEnded = true;
    },
    on(_event: string, _listener: (...args: unknown[]) => void): unknown {
      return res;
    },
    off(_event: string, _listener: (...args: unknown[]) => void): unknown {
      return res;
    },
  };
  return { res: res as unknown as Response, frames };
}

/** 从 SSE 帧里找第一条 error 事件的消息（没有则 null）。 */
export function firstErrorFrameMessage(frames: readonly string[]): string | null {
  for (const frame of frames) {
    if (!frame.startsWith('event: error')) continue;
    const dataLine = frame.split('\n').find((line) => line.startsWith('data: '));
    if (!dataLine) return 'run 以 error 事件结束';
    try {
      const parsed = JSON.parse(dataLine.slice('data: '.length)) as { message?: string; code?: string };
      return parsed.message ?? parsed.code ?? 'run 以 error 事件结束';
    } catch {
      return 'run 以 error 事件结束（错误帧不可解析）';
    }
  }
  return null;
}

/** 以「无客户端」方式跑一次 agent run；不抛异常，结论落在返回值里。 */
export async function runHeadless(
  loop: AgentLoopService,
  req: AgentRunRequest,
  signal?: AbortSignal,
): Promise<HeadlessRunResult> {
  const { res, frames } = createHeadlessResponse();
  const writer = new SseWriter(res);
  const controller = new AbortController();
  try {
    await loop.run(req, writer, signal ?? controller.signal);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err), frames: frames.length };
  } finally {
    writer.close();
  }
  const errorMessage = firstErrorFrameMessage(frames);
  return errorMessage ? { ok: false, error: errorMessage, frames: frames.length } : { ok: true, frames: frames.length };
}
