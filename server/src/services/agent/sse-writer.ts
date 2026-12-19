/**
 * SseWriter — typed event → frame bridge for the agent loop. Thin over utils/sse.ts;
 * exists so services never touch Express Response directly (dependency rule).
 */

import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { setSSEHeaders, startSSEHeartbeat, endSSE } from '../../utils/sse.js';
import type { AgentEvent, AgentEventMap, AgentEventName, AgentRunStage } from '../../types/agent-events.js';

export interface SseWriterOptions {
  /** 单连接待发送字节上限；超过即中止（默认 8 MiB，足够容纳正常大 delta）。 */
  maxPendingBytes?: number;
  /** 单帧字节上限；超限的 tool_result 会先裁再发（默认 1 MiB）。 */
  maxFrameBytes?: number;
  /** 超限回调：用于 abort 本次 run，停止继续读取上游。 */
  onOverflow?: (pendingBytes: number) => void;
}

const DEFAULT_MAX_PENDING_BYTES = 8 * 1024 * 1024;
/**
 * 单帧字节上限（默认 1 MiB）。
 *
 * 为什么需要：`tool_result` 帧里带的是**工具的完整 payload**，而 `fs.read` 的
 * `maxBytes` schema 上限是 10 MiB —— 读一个大文件就足以让单帧超过 8 MiB 的
 * pending 阈值，于是 `onOverflow → abort()` 把本次 run 打死。也就是说
 * 「按手册读大文件」这条合法路径会被自己的背压闸门判死。
 *
 * 职责归属：**出站体积是 writer 的事**，不是每个工具的事 —— 工具只管产出，
 * writer 负责让任何 payload 都变成可发送的帧。这与 `pendingBytes` 的检查
 * 放在同一层，避免「渲染层裁给模型、执行器裁给库、SSE 没人裁」的三角漏洞。
 */
const DEFAULT_MAX_FRAME_BYTES = 1024 * 1024;
/** 裁剪后单个字符串字段的上限（够显示，也不至于让帧失控）。 */
const WIRE_STRING_LIMIT = 8000;

/** 递归裁剪过长字符串；对象/数组保持原形状，调用方不必知道 payload 的 schema。 */
function clipLongStrings(value: unknown, limit: number, depth = 0): unknown {
  if (typeof value === 'string') {
    if (value.length <= limit) return value;
    return `${value.slice(0, limit)}…[已裁 ${value.length - limit} 字符；完整内容见 resultId / artifactPath]`;
  }
  // 深度上限：payload 来自外部工具，不能假设它一定无环/有限深。
  if (value === null || typeof value !== 'object' || depth >= 6) return value;
  if (Array.isArray(value)) return value.map((item) => clipLongStrings(item, limit, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = clipLongStrings(item, limit, depth + 1);
  }
  return out;
}

/**
 * 把一帧裁到可发送尺寸。只对 `tool_result` 生效：其余事件载荷本来就是小对象，
 * 动它们只会让事件语义变模糊。
 *
 * 两段式：先裁超长字符串（保留 payload 形状，前端 `serializeResult` 照常渲染）；
 * 还是超限就把 `data` 整体换成 null 并标 `dataOmitted` —— 此时 UI 仍拿得到
 * `resultId` / `artifactPath`，完整内容在库与归档里，不丢证据。
 */
export function fitWirePayload(
  event: string,
  payload: unknown,
  maxBytes: number = DEFAULT_MAX_FRAME_BYTES,
): { payload: unknown; clipped: boolean } {
  const size = (value: unknown): number => Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8');
  if (event !== 'tool_result' || !payload || typeof payload !== 'object') {
    return { payload, clipped: false };
  }
  if (size(payload) <= maxBytes) return { payload, clipped: false };

  const record = payload as Record<string, unknown>;
  const clippedRecord: Record<string, unknown> = { ...record, truncated: true };
  clippedRecord.data = clipLongStrings(record.data, WIRE_STRING_LIMIT);
  if (size(clippedRecord) <= maxBytes) return { payload: clippedRecord, clipped: true };

  clippedRecord.data = null;
  clippedRecord.dataOmitted = true;
  return { payload: clippedRecord, clipped: true };
}

export class SseWriter {
  private readonly stopHeartbeat: () => void;
  private closed = false;
  /** R3：run 级阶段计时。writer 与单次请求一一对应，天然是 run 的作用域。 */
  private stageRunId = '';
  private stageStartedAt = 0;
  private readonly emittedStages = new Set<AgentRunStage>();
  /** D32：自上次 drain 以来未冲刷的字节数（res.write 返回 false 时累加）。 */
  private pendingBytes = 0;
  private overflowed = false;
  private readonly onDrain = (): void => {
    this.pendingBytes = 0;
  };
  /** 单帧字节上限（随 options.maxFrameBytes 可调，测试用它构造小阈值）。 */
  private readonly maxFrameBytes: number;

  constructor(
    private readonly res: Response,
    private readonly options: SseWriterOptions = {},
  ) {
    this.maxFrameBytes = options.maxFrameBytes ?? DEFAULT_MAX_FRAME_BYTES;
    setSSEHeaders(res);
    this.stopHeartbeat = startSSEHeartbeat(res);
    res.on?.('drain', this.onDrain);
  }

  /** 请求被接受时调用一次（在访问上游之前），返回本次 run 的标识。 */
  beginRunStage(runId: string = randomUUID()): string {
    if (this.stageStartedAt === 0) {
      this.stageRunId = runId;
      this.stageStartedAt = Date.now();
    }
    return this.stageRunId;
  }

  /** 当前 run 标识（未开始时为空串）。 */
  get runId(): string {
    return this.stageRunId;
  }

  /**
   * 发一个阶段事件。同一阶段只发一次——connecting 由 controller 与 loop 双保险时不会重复，
   * 多轮迭代中的 reasoning / content 也不会把流刷成噪声。
   * 例外：`plan:unit` 是「逐交付物」事件，同一 run 内必须按 unit-0 / unit-1… 多次出现，
   * 靠 detail 区分，故对它不做去重（去重会把第 2 条起全部吞掉）。
   */
  emitStage(stage: AgentRunStage, detail: string | null = null): void {
    if (this.closed || this.res.writableEnded || this.res.destroyed) return;
    if (this.stageStartedAt === 0) this.beginRunStage();
    if (stage !== 'plan:unit' && this.emittedStages.has(stage)) return;
    this.emittedStages.add(stage);
    const now = Date.now();
    this.emit('stage', {
      runId: this.stageRunId,
      stage,
      at: now,
      elapsedMs: now - this.stageStartedAt,
      detail,
    });
  }

  emit<K extends AgentEventName>(event: K, payload: AgentEventMap[K]): void {
    if (this.closed || this.res.writableEnded || this.res.destroyed) return;
    // 出站体积闸：先裁帧再发（见 fitWirePayload 注释——大 payload 不能靠背压 abort 收场）。
    const fitted = fitWirePayload(event as string, payload as unknown, this.maxFrameBytes);
    const frame = `event: ${event}\ndata: ${JSON.stringify(fitted.payload)}\n\n`;
    const flushed = this.res.write(frame);
    if (flushed) {
      this.pendingBytes = 0;
      return;
    }
    // 慢读客户端：内核缓冲已满。累计未冲刷字节，超过上限就中止，避免内存放大。
    this.pendingBytes += Buffer.byteLength(frame, 'utf8');
    const limit = this.options.maxPendingBytes ?? DEFAULT_MAX_PENDING_BYTES;
    if (this.pendingBytes > limit && !this.overflowed) {
      this.overflowed = true;
      this.options.onOverflow?.(this.pendingBytes);
      // 尽量给客户端一个明确终止原因，然后收尾（不再继续堆积）。
      try {
        this.res.write(
          `event: error\ndata: ${JSON.stringify({
            code: 'SSE_BACKPRESSURE',
            message: `客户端读取过慢：待发送数据超过 ${limit} 字节，已中止本次任务`,
            retryable: false,
          })}\n\n`,
        );
      } catch {
        /* 连接可能已坏，忽略 */
      }
      this.close();
    }
  }

  emitEvent(agentEvent: AgentEvent): void {
    this.emit(agentEvent.type, agentEvent.payload as never);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stopHeartbeat();
    this.res.off?.('drain', this.onDrain);
    endSSE(this.res);
  }

  get isClosed(): boolean {
    return this.closed;
  }
}
