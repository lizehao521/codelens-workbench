/**
 * ProactiveRunner —— 主动型的「创建会话 + 发起一次 agent run」薄封装。
 *
 * A（例行任务）与 B（工作提案 approve）共用它：
 *   1. 解析目标模型（resolveRunTarget）；
 *   2. 新建会话（title = 例行任务标题 / 提案标题）——会话列表里因此能一眼看出
 *      「这是机器自己开的」，也符合「新建会话 → 写入 prompt 作为 user message → 发起 run」；
 *   3. 后台跑 runHeadless（不阻塞 HTTP 响应，也不阻塞 60s 调度心跳）。
 *
 * 刻意**不含**预算判断：预算闸在调用方（routine.service / work-proposal.service）检查，
 * 因为「跳过要记账、拒绝要报错」是各自的语义，runner 只负责执行。
 * 抽出接口（ProactiveRunner）是为了让单测能注入 mock，不必真的跑 LLM。
 */

import type { Db } from '../../repositories/db.js';
import type { SessionRepository } from '../../repositories/session.repository.js';
import type { AgentLoopService } from '../agent/agent-loop.service.js';
import { runHeadless } from '../agent/headless-run.service.js';
import { resolveRunTarget } from './run-target.js';

/** 主动型 run 的发起原因：决定会话来源标签与后续回写。 */
export type ProactiveRunSource = 'routine' | 'proposal';

export interface ProactiveRunRequest {
  /** 会话标题（例行任务标题 / 提案标题）。 */
  title: string;
  /** 作为 user message 写入并驱动本次 run 的文本。 */
  prompt: string;
  source: ProactiveRunSource;
  /** 后台 run 结束后的回写钩子（例如提案 approved → done）；异常被吞掉不影响主流程。 */
  onSettled?: (result: ProactiveRunResult) => void;
}

export interface ProactiveRunResult {
  /** 新建的会话 id；创建失败时为空串。 */
  sessionId: string;
  /** 是否已把 run 发出去（会话建成 + 后台 run 已启动）。 */
  started: boolean;
  /** started=false 时的原因。 */
  error?: string;
}

export interface ProactiveRunner {
  start(req: ProactiveRunRequest): Promise<ProactiveRunResult>;
}

export interface ProactiveAgentRunnerDeps {
  db: Db;
  sessions: SessionRepository;
  loop: AgentLoopService;
}

export class ProactiveAgentRunner implements ProactiveRunner {
  constructor(private readonly deps: ProactiveAgentRunnerDeps) {}

  async start(req: ProactiveRunRequest): Promise<ProactiveRunResult> {
    const target = resolveRunTarget(this.deps.db);
    let sessionId = '';
    try {
      const session = this.deps.sessions.create({
        provider: target.provider,
        model: target.model,
        title: req.title,
      });
      sessionId = session.id;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[proactive] 创建会话失败（${req.source}）：${message}`);
      return { sessionId: '', started: false, error: `创建会话失败：${message}` };
    }

    // 后台执行：不 await（run 可能跑几分钟），结果只回写调用方的钩子。
    void runHeadless(this.deps.loop, {
      sessionId,
      provider: target.provider,
      model: target.model,
      message: req.prompt,
      channelMode: 'auto',
      temperature: 0.3,
      maxTokens: 2048,
    })
      .then((result) => {
        if (!result.ok) {
          console.warn(`[proactive] run 未成功（${req.source}, session=${sessionId}）：${result.error ?? '未知原因'}`);
        }
        notifySettled(req, { sessionId, started: result.ok, error: result.ok ? undefined : result.error });
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[proactive] run 异常（${req.source}, session=${sessionId}）：${message}`);
        notifySettled(req, { sessionId, started: false, error: message });
      });

    return { sessionId, started: true };
  }
}

/**
 * 回写调用方钩子：**只调一次、异常吞掉**（契约）。
 * 旧实现把 `req.onSettled?.()` 直接写在 `.then()` 里：钩子自己抛错会被 `.catch()` 接住再调一次
 * （「成功」被污染成「失败」），第二次仍可能抛成 unhandledRejection——「异常被吞掉」只是注释。
 */
export function notifySettled(req: ProactiveRunRequest, result: ProactiveRunResult): void {
  try {
    req.onSettled?.(result);
  } catch (err) {
    console.warn(
      `[proactive] onSettled 回调异常（${req.source}）：${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
