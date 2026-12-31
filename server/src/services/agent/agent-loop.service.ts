/** Agent loop (AC-02 / architecture 4.4): 驱动 channel 轮次 → 工具解析 → 门控执行 → 观察回灌；长生命周期依赖注入一次，per-request 服务（approvals/executor/context-manager）在 run() 内构建以持有本次 SSE 流。 */

import type { SessionRepository, SessionRow } from '../memory/session.repository.js'; import type { MessageRepository } from '../memory/message.repository.js';
import type { ChannelMode, ThinkingLevel } from '../../types/contracts/session.js'; import { clampThinkingLevel } from '../../types/contracts/session.js';
import type { ToolCallRepository, ToolCallRow } from '../memory/tool-call.repository.js'; import type { ToolResultRepository } from '../memory/tool-result.repository.js';
import type { ApprovalRepository } from '../memory/approval.repository.js'; import type { ProviderCapabilityRepository } from '../memory/provider-capability.repository.js';
import type { OpenAICompatibleAdapter } from '../../providers/openai-compatible.adapter.js'; import type { ToolRegistry } from '../tools/registry.service.js';
import { ToolExecutor } from '../tools/executor.service.js'; import type { ToolDefinition, ReviewFacts } from '../../types/tool.js';
import type { AgentFinishReason, AgentRunStage } from '../../types/agent-events.js'; import type { Usage } from '../../types/index.js';
import { ApprovalService } from './approval.service.js'; import { AbortRegistry } from './abort-registry.js'; import { CallResolver } from './call-resolver.js';
import { ChannelRouter, type Channel } from './channel-router.service.js';
import { resolveTrialTarget, selectFilesToSnapshot, selectCreatedFiles, type TrialLock } from './agent-loop.helpers.js'; import { adaptOutputBudget, OUTPUT_BUDGET_MAX_RETRIES } from './output-budget.js'; import { persistContinuation, shouldRetryTruncated, isReasoningOnlyTruncation } from './output-continuation.js';
import { CircuitBreaker } from './circuit-breaker.js'; import { executeBatchGuarded } from './tool-batch-deadline.js';
import { unverifiedExecutionClaim } from './final-answer-evidence.js'; import { finalAnswerProblem } from './final-answer-verdict.js'; import { writeOccupancyForTurn } from './write-occupancy.js';
import { ContextManager } from './context-manager.service.js'; import { LoopDetector } from './loop-detector.js';
import { ConvergenceDetector, digestToolArgs } from './convergence-detector.js'; import { checkConvergence, collectCircuitFeedback, insertAssistantToolCallMessage, invalidArgsToolRecord } from './agent-tool-round.js';
import { checkTermination, createBudget, deriveTokenBudget, extendTokenBudget, type BudgetHit, type BudgetState } from './loop-budget.js';
import { runNativeTurn } from './native-channel.js'; import { renderToolCatalogue, runReactTurn } from './react-channel.js';
import type { TurnIR } from './turn-ir.js'; import { SseWriter } from './sse-writer.js';
import { RunCancellation, describeCancel } from './run-cancel.js'; import { buildSystemPrompt, buildRuntimeSections } from './system-prompt.js';
import type { TaskKind } from './task-prompts.js'; import { config } from '../../config/env.js';
import { argsDigest } from '../../utils/digest.js'; import { estimateAssistantTokens, estimateTextTokens } from './token-estimator.js';
import { runGateway } from '../tools/security-gateway.js';
import { recallConsolidationConfig } from '../memory/recall-consolidation-config.js'; import { FallbackBudgetService } from './fallback-budget.service.js';
import type { UpdateService } from './update.service.js'; import type { JudgeService } from '../judge/judge.service.js';
import type { SandboxPermissionService } from '../tools/sandbox-permission.service.js'; import type { TraceService, TraceSpanKind } from '../observability/trace.service.js';
import type { CheckpointService } from '../tx/checkpoint.service.js'; import type { SandboxGrantService } from '../tools/sandbox-grant.service.js';
import type { ReviewService, ReviewContext } from './review.service.js'; import { buildReviewFacts } from './review-facts.js';
import { maybeDepositLesson } from './agent-lesson-deposit.js'; import { handleTurnCatch } from './agent-turn-catch.js';
import { finishRun } from './agent-finish.js'; import { prepareRun, type PreparedRun } from './run-assembly.js';
import type { RunStateService } from './run-state.service.js'; import { cleanupForgedTools } from '../tools/forged-tool-lifecycle.js';
import { runReasonerSlot } from './run-reasoner-slot.js'; import { runRecallSlot } from './run-recall-slot.js';
import { decideThinkingDowngrade } from './budget-downgrade.js'; import { SlotCircuitBreaker } from './slot-circuit-breaker.js';
import { readSlotSettings } from './slot-config.js'; import { recordShadowAudit } from '../rsi/cross-generation-bridge.js';
import { runRefineSlot } from './run-slots.js'; import { runPlanBranch } from '../plan/plan-branch.js';
import { runPlaybookStage, defaultRepoRoot } from './playbook-injection.js'; import { reportCheckpointFailure } from './checkpoint-notice.js';

export interface AgentRunRequest {
  sessionId?: string;
  provider: string;
  model: string;
  apiKey?: string;
  /** 客户端来源 IP（兜底 Key 试用/预算闸键）；由 controller 注入 req.ip。 */
  clientIp?: string;
  /** 自定义 Provider（provider='custom'）的 Base URL，随请求透传给 providerBaseUrl。 */
  customBaseUrl?: string;
  message: string;
  /** 四类任务模式：合成进两通道的 system prompt（缺省 = 自由对话）。 */
  taskKind?: TaskKind;
  /** 执行方式：按计划 / 目标模式；缺省不追加执行方式段。 */
  executionMode?: 'plan' | 'goal';
  tools?: string[];
  channelMode: ChannelMode;
  /** 是否计入 RSI 测量（缺省 true）。false = 只干活/学习，不参与跨代对账。 */
  rsiMeasure?: boolean;
  /** 测量采样次数（缺省 1）。>1 时 RSI 读数取最近 N 次同探针判决的均值。 */
  rsiMeasureSamples?: number;
  temperature: number;
  maxTokens: number;
  resumeFromCallId?: string;
  overrideArguments?: Record<string, unknown>;
  /** 思考档位：0=直觉/1=推理/2=深度/3=专家。优先级：请求级 > 会话级 > 全局默认(THINKING_LEVEL)。 */
  thinkingLevel?: 0 | 1 | 2 | 3;
  /** 修饰槽（A 刀）：可选、成对；缺省 = 不启用修饰，单模型直跑（零额外调用）。 */
  refineProvider?: string;
  refineModel?: string;
  /** 思考槽（C 刀）：可选、成对；缺省 = 跟随执行模型，不产生独立调用。 */
  reasonerProvider?: string;
  reasonerModel?: string;
  /** 思考槽扩展（v1.1）：跨 Provider 时自带 Base URL 与密钥，与执行模型解耦。 */
  reasonerBaseUrl?: string;
  reasonerApiKey?: string;
  /** 写范围锁（scope lock）：本次 run 允许写的沙箱内相对路径前缀。缺省 = 不限制。 */
  writeScope?: { allow: string[] };
}

export interface AgentLoopDeps {
  sessions: SessionRepository;
  messages: MessageRepository;
  toolCalls: ToolCallRepository;
  toolResults: ToolResultRepository;
  approvals: ApprovalRepository;
  approvalService: ApprovalService;
  capabilities: ProviderCapabilityRepository;
  registry: ToolRegistry;
  adapter: OpenAICompatibleAdapter;
  abortRegistry: AbortRegistry;
  sandboxRoot: string;
  providerBaseUrl: (provider: string, customBaseUrl?: string) => string;
  serverApiKey: string;
  fallbackBudget: FallbackBudgetService;
  /**
   * 试用锁定（可选）：未自带 BYOK Key 的请求固定走服务端指定的上游与模型。
   * 不提供时保持历史行为（用请求里的 provider/model + 兜底 Key）。
   */
  trialLock?: TrialLock | null;
  /**
   * 强化内核 Update 闭环（可选）。提供时：
   *  - 每轮 Act 的 system prompt 会注入当前 π'（上一轮沉积的经验）；
   *  - 任务结束时，若工具执行有纠正性失败，会把一条经验沉积进 π。
   * 不提供时退化为历史行为（零影响，向后兼容）。
   */
  policy?: UpdateService;
  /**
   * 判据塔（可选）。提供时，任务结束会先由 Judge 作出结构化判决 r，
   * 再由 Update 消费 r 生成经验（r 必须来自 Judge，不能来自「看起来不错」）。
   * 不提供时退化为按工具失败计数沉积经验的历史行为。
   */
  judge?: JudgeService;
  /**
   * RSI 跨代对账（可选，L1 机械桥）。提供时，任务收尾会在 Judge 判决 + Update 写 π 之后，
   * 再走一次 RSI bridge：把当前 run 的 verdicts 转成 RSI Manifest，查上一代 manifest，
   * 调 krsi CLI 做四态对比。
   *
   * 双轨并存：RSI verdict **不**阻断现有闭环，UpdateService 照常写 π 增量。
   * RSI 只落 policy_rsi_runs 审计表供事后复盘。
   *
   * 不提供时完全跳过（零影响，向后兼容）。
   */
  rsi?: import('../rsi/rsi-bridge.service.js').RsiBridgeService;
  /**
   * SQLite 句柄（可选）。RSI 归因器直接向 policy_injections 落审计行，
   * 需要它才能工作。不传时归因整段跳过 —— 表现为「对账有结果、但没有经验沉淀」。
   */
  db?: import('../../repositories/db.js').Db;
  /**
   * RSI 归因器 LLM 凭证（可选）。提供时：krsi 判 not_improved / refused 后，
   * 会调 LLM 归因并把归因经验写回 policy_injections 作为 π'。
   * 不提供时跳过归因，RSI 只有旁路对账（零影响，向后兼容）。
   */
  rsiAttributorApiKey?: string;
  rsiAttributorBaseUrl?: string;
  rsiAttributorModel?: string;
  /**
   * 沙箱权限服务（可选）：提供 allowDirs（沙箱外白名单）与 autoApprove（审批豁免）。
   * 提供时，运行时 gateway / executor 实时读取最新配置（PUT 后立即生效，无需重启）。
   * 不提供时退化为历史行为（无白名单、审批条照常弹出），向后兼容。
   */
  sandboxPermissions?: SandboxPermissionService;
  /**
   * 运行轨迹（可选，观测面）。提供时，一次 run 会记一条 trace，
   * 其下按序记录 act（工具动作）/ judge（判决）/ update（策略更新）三类 span。
   *
   * 不提供时不做任何埋点，行为与历史一致（向后兼容）。
   */
  trace?: TraceService;
  /**
   * 服务关闭信号（可选）。提供时，SIGTERM/SIGINT → runtime.close() 会取消所有在途 run，
   * 而不是等上游超时或工具跑完。
   */
  shutdownSignal?: AbortSignal;
  /**
   * 工作区快照（可选）。提供时，每轮文件修改前自动捕获「本轮将改动的文件」，
   * 出问题可按快照 id 回滚；捕获失败只告警，不阻断任务。
   * 不提供时不捕获，行为与历史一致（向后兼容）。
   */
  checkpoint?: CheckpointService;
  /**
   * 目录授权（可选）：工作区外首次访问弹一次授权，放行后并入 allowedDirs。
   * 不提供时保持历史行为（越界访问直接拒绝，不弹授权）。
   */
  grants?: SandboxGrantService;
  /**
   * 独立复核（可选）：不可逆调用在执行前同步等结论，可逆调用在执行后并行回填。
   * 不提供时跳过复核（零影响）。
   */
  review?: ReviewService;
  /**
   * RunState（可选）：结构化记录 run 的阶段/工具/审批/文件改动/成本，
   * 收尾生成汇报卡。不提供时不记录，行为与历史一致。
   */
  runState?: RunStateService;
  /** 技能库（可选）：提供且启用时按当前 message 匹配 topK=3 技能注入 system prompt；否则零开销（向后兼容）。 */
  skillLibrary?: import('../skills/skill-library.service.js').SkillLibraryService;
  contractAuthority?: import('../governance/contract-authority.js').ContractAuthority; budgetAuthority?: import('../governance/budget-authority.js').BudgetAuthority; monotonicGate?: import('../governance/monotonic-gate.js').MonotonicApplyHook;
  /**
   * Provider 模型仓库（可选）。用于 ChannelRouter 复用统一 EOL 探测结果。
   */
  providerModelRepo?: import('../../repositories/provider-model.repository.js').ProviderModelRepository; }

// 纯函数辅助已抽到 agent-loop.helpers.ts（行数棘轮）；保留 re-export 兼容既有 import。
export type { TrialLock } from './agent-loop.helpers.js';
export { resolveTrialTarget, selectFilesToSnapshot, selectCreatedFiles } from './agent-loop.helpers.js';

export interface RunLoopParams {
  sse: SseWriter;
  session: SessionRow;
  req: AgentRunRequest;
  apiKey: string;
  budget: BudgetState;
  usage: Usage;
  firstTokenMs: () => number | null;
  onFirstToken: (kind: 'reasoning' | 'content') => void;
  runId: string;
  decision: Awaited<ReturnType<ChannelRouter['decide']>>;
  executor: PreparedRun['executor'];
  contextManager: PreparedRun['contextManager'];
  resolver: CallResolver;
  breaker: CircuitBreaker;
  detector: LoopDetector;
  convergence: ConvergenceDetector;
  reportedCircuit: Set<string>;
  review: ReviewService | undefined;
  reviewCtx: ReviewContext;
  turnSignal: AbortSignal;
  traceId: string | null;
  userMsg: { id: string };
  isFallback: boolean;
  status: { value: 'ok' | 'error' };
  setOccupancy?: (value: number) => void;
}

type TurnView = Awaited<ReturnType<ContextManager['buildView']>>;
type ProviderTools = ReturnType<ToolRegistry['toProviderTools']>;
/** run 级前奏产物：任务书段 + 规划段 + 召回结果（都是 run 级常量）。 */
interface PreludeSections { briefSection: string; planSection: string; recall: ReturnType<typeof runRecallSlot>; }
type TurnPrep = { kind: 'stop' } | { kind: 'go'; view: TurnView; providerTools: ProviderTools };
/** turn 循环的 run 级状态（跨轮可变：通道可降级、预算可降档）。 */
interface LoopState {
  channel: Channel; degraded: boolean; degradedReason: string | null; thinkingLevel: 0 | 1 | 2 | 3;
  maxTokens: number; budgetAdaptCount: number; executedCalls: number; toolDefs: ToolDefinition[]; systemPrompt: string;
}

export class AgentLoopService {
  readonly approvalService: ApprovalService;
  private readonly channelRouter: ChannelRouter;
  /**
   * 每个进行中 run 的轨迹 id，**按会话隔离**。
   *
   * 为什么不用实例字段「当前 trace」：agent-loop 是单实例多会话并发服务
   * （AGENT_MAX_CONCURRENT 默认 3），实例字段会被并发的另一个 run 覆盖，
   * 于是 A 会话的 span 会被记到 B 的轨迹上。按 session.id 存则互不干扰，
   * 且 run 的所有出口都经过 finally，清理是有保证的。
   */
  private readonly activeTraces = new Map<string, string>();
  /**
   * 本次 run 是否**不**计入 RSI 测量（rsiMeasure=false 的"干活轮"）。
   * 按 sessionId 记录，finish 时清除 —— 干活轮照常判决与学习，只是不进跨代对账。
   */
  private readonly nonMeasureSessions = new Set<string>();
  /**
   * 测量采样次数（按 sessionId）。测量轮由请求带入；finish 时清除。
   * 只在 rsiMeasure=true 的 run 上生效，交给 RsiBridgeService 做多样本均值。
   */
  private readonly measureSampleCounts = new Map<string, number>();
  /** 汇报卡每个 run 只发一次（finish 可能被多个出口调用）。 */
  private readonly reportedRuns = new Set<string>();
  /**
   * C 刀：思考槽熔断器。进程内共享，key 含 sessionId —— 同一会话的连续失败
   * 才会触发冷却，不会把另一个会话的正常调用一起短路；重启即清空（可 revert）。
   */
  private readonly slotBreaker = (() => {
    const s = readSlotSettings();
    return new SlotCircuitBreaker({ threshold: s.circuitThreshold, cooldownMs: s.circuitCooldownMs });
  })();

  constructor(private readonly deps: AgentLoopDeps) {
    this.approvalService = deps.approvalService;
    this.channelRouter = new ChannelRouter(deps.adapter, deps.capabilities, deps.providerModelRepo);
  }

  /** The router is shared so the sessions controller can trigger model-switch probes. */
  router(): ChannelRouter {
    return this.channelRouter;
  }

  /**
   * 会话/预算/轨迹/RunState 的前置装配。失败时已通过 SSE 报错，调用方直接 return。
   */
  private async prepareSession(p: { req: AgentRunRequest; sse: SseWriter; signal: AbortSignal }): Promise<
    | { runId: string; apiKey: string; clientIp: string; isFallback: boolean; session: SessionRow; budget: BudgetState;
        usage: Usage; onFirstToken: (kind: 'reasoning' | 'content') => void; firstTokenMs: () => number | null;
        cancel: RunCancellation; turnSignal: AbortSignal; traceId: string | null; controller: AbortController }
    | null
  > {
    const { req, sse, signal } = p;
    const runId = sse.beginRunStage();
    sse.emitStage('connecting');
    const apiKey = req.apiKey?.trim() || this.deps.serverApiKey;
    if (!apiKey) {
      sse.emit('error', { code: 'MISSING_API_KEY', message: '未配置 API Key，请在设置页填写', retryable: false });
      return null;
    }

    const clientIp = req.clientIp ?? 'unknown';
    const isFallback = !req.apiKey?.trim() && this.deps.serverApiKey.length > 0;
    const target = resolveTrialTarget(req, isFallback, this.deps.trialLock);
    req.provider = target.provider;
    req.model = target.model;
    req.customBaseUrl = target.customBaseUrl;

    if (isFallback && this.deps.fallbackBudget) {
      const gate = this.deps.fallbackBudget.reserve(clientIp);
      if (!gate.ok) {
        sse.emit('error', {
          code: 'BUDGET_EXCEEDED',
          message: gate.message ?? '兜底 Key 额度已用尽，请配置自己的 API Key',
          retryable: false,
        });
        return null;
      }
    }

    const usage = { promptTokens: 0, completionTokens: 0 };
    const runStartedAt = Date.now();
    let firstTokenAt: number | null = null;
    const onFirstToken = (kind: 'reasoning' | 'content'): void => {
      if (firstTokenAt === null) firstTokenAt = Date.now();
      sse.emitStage(kind);
      this.deps.runState?.stage(runId, kind);
    };
    const firstTokenMs = (): number | null => (firstTokenAt !== null ? firstTokenAt - runStartedAt : null);

    let session: SessionRow | undefined;
    if (req.sessionId) session = this.deps.sessions.get(req.sessionId);
    else session = this.deps.sessions.create({ provider: req.provider, model: req.model });
    if (!session) {
      sse.emit('error', { code: 'SESSION_NOT_FOUND', message: '会话不存在或已被删除', retryable: false });
      return null;
    }

    if (req.rsiMeasure === false) {
      this.nonMeasureSessions.add(session.id);
      this.measureSampleCounts.delete(session.id);
    } else {
      this.nonMeasureSessions.delete(session.id);
      this.measureSampleCounts.set(session.id, Math.max(1, req.rsiMeasureSamples ?? 1));
    }

    if (this.deps.abortRegistry.isActive(session.id)) {
      // D19：被新请求取代的旧任务，中止原因应显示「被新请求取代」而非「用户中止」。
      await this.deps.abortRegistry.abortAndWait(session.id, undefined, 'superseded');
    }
    // 超时放行不等于旧 run 已退出：必须等 settled 才能接管同一 session，否则并发双写。
    if (!this.deps.abortRegistry.canProceed(session.id)) {
      sse.emit('error', { code: 'AGENT_BUSY', message: '会话仍有上一个任务在收尾，请稍后重试', retryable: true });
      return null;
    }
    // traceId / RunState 必须等旧 run 退出后再登记：先写会让旧 run 的 finish() 读到新 trace，最终误删映射。
    this.deps.runState?.start({ runId, sessionId: session.id, provider: req.provider, model: req.model, channel: req.channelMode });
    this.deps.runState?.stage(runId, 'connecting');
    const traceId = this.deps.trace?.startTrace(session.id, `run:${req.provider}/${req.model}`)?.traceId ?? null;
    if (traceId) this.activeTraces.set(session.id, traceId);
    const registryController = this.deps.abortRegistry.register(session.id);
    const cancel = new RunCancellation()
      .link(registryController.signal, 'abort')
      .link(signal, 'abort')
      .link(this.deps.shutdownSignal, 'shutdown');
    const turnSignal = cancel.signal;
    const budget: BudgetState = createBudget({
      maxToolCalls: config.agentMaxToolCalls,
      totalBudgetMs: config.agentTaskBudgetMs,
      maxIterations: config.agentHardMaxIterations,
      hardWallClockMs: config.agentHardWallClockMs,
      hardTokenBudget: config.agentHardTokenBudget,
    });

    return { runId, apiKey, clientIp, isFallback, session, budget, usage, onFirstToken, firstTokenMs, cancel, turnSignal, traceId, controller: registryController };
  }

  async run(req: AgentRunRequest, sse: SseWriter, signal: AbortSignal): Promise<void> {
    // R3：controller 已在最前面发过 connecting（幂等）；这里兜底保证直接调用方也有 run 标识。
    const prep = await this.prepareSession({ req, sse, signal });
    if (!prep) return;
    const { runId, apiKey, clientIp, isFallback, session, budget, usage, firstTokenMs, onFirstToken, cancel, turnSignal, traceId, controller } = prep;
    let traceStatus: 'ok' | 'error' = 'error'; // A35-B-2：悲观初值，抛错记 error 不假成功
    try {
      // 复核上下文：与主脑同一上游，但输入只有事实（ReviewFacts 类型层面隔离）。
      const reviewCtx = {
        runId,
        sessionId: session.id,
        provider: req.provider,
        model: req.model,
        apiKey,
        baseUrl: this.deps.providerBaseUrl(req.provider, req.customBaseUrl),
      };
      const review = this.deps.review;
      let currentOccupancy: number | null = null;
      const { executor, contextManager, breaker, detector, convergence, reportedCircuit, resolver } = prepareRun(
        {
          toolCalls: this.deps.toolCalls, toolResults: this.deps.toolResults, registry: this.deps.registry,
          db: this.deps.db,
          messages: this.deps.messages, adapter: this.deps.adapter, sandboxRoot: this.deps.sandboxRoot,
          sandboxPermissions: this.deps.sandboxPermissions, checkpoint: this.deps.checkpoint,
          grants: this.deps.grants, runState: this.deps.runState, review, sessions: this.deps.sessions, contractAuthority: this.deps.contractAuthority, budgetAuthority: this.deps.budgetAuthority, // R35-C2：治理权威/计数仓库此前漏传 → prepareRun 内签发/gateFor 全 undefined（开关开了也假启用）
        },
        {
          approvals: this.approvalService, channelRouter: this.channelRouter, sse, req, budget, runId,
          turnSignal, reviewCtx, baseUrl: reviewCtx.baseUrl, apiKey,
          allowedDirs: this.deps.sandboxPermissions?.allowDirs ?? [], sessionId: session.id,
          contextOccupancy: () => currentOccupancy,
          finishReason: () => cancel.cancelled ? 'aborted' : null,
        },
      );

      const onAbort = (): void => {
        budget.aborted = true;
        this.approvalService.abortSession(session!.id);
        this.deps.grants?.abortSession(session!.id);
      };
      // 取消上下文是唯一权威来源：无论 abort 来自断连、POST 还是服务关闭，
      // 都走这里收尾（含唤醒被审批挂起的执行器）。
      cancel.signal.addEventListener('abort', onAbort, { once: true });
      if (cancel.signal.aborted) onAbort();
      // 请求级断连还要同步到 registry，避免稍后的 POST /agent/abort 对一个
      // 已经不在的 run 返回 aborted=true（状态自相矛盾）。
      signal.addEventListener('abort', () => this.deps.abortRegistry.abort(session!.id), { once: true });

      /** 统一的中止收尾：不把用户中止（或服务关闭）当成上游错误上报。 */
      const finishCancelled = (): void => {
        const detail = describeCancel(cancel.reason);
        sse.emitStage('aborted', detail);
        this.finish(sse, session, 'aborted', budget.iteration, usage, detail, undefined, budget.tokenBudget, firstTokenMs(), undefined, budget.startedAt);
      };

      // ── AC-10 resume: rewind + re-execute one step ───────────────────────────
      if (req.resumeFromCallId) {
        const target = this.deps.toolCalls
          .listBySession(session.id)
          .find((row) => row.call_id === req.resumeFromCallId);
        if (target) {
          this.deps.toolCalls.markSkippedFrom(target.id);
          const rewound = this.deps.messages.deleteAfter(session.id, target.message_id); this.deps.sessions.bumpCounters(session.id, -rewound.removed, -rewound.tokens); // R33-C2：回退同款回落计数器
          await this.reExecuteStep(req, target, executor, turnSignal);
          budget.iteration = target.iteration;
        }
      }

      // ── user message ─────────────────────────────────────────────────────────
      const userMsg = this.deps.messages.insert({
        sessionId: session.id,
        role: 'user',
        content: req.message,
        tokens: estimateTextTokens(req.message),
      });
      this.deps.sessions.bumpCounters(session.id, 1, userMsg.tokens);

      // ── channel decision + first meta ────────────────────────────────────────
      // 能力探测必须吃 run 级 signal：等待首事件期间中止时，探测请求随之中止，
      // 而不是跑完 4,982 ms 再写回能力表（R5 实测）。
      let decision: Awaited<ReturnType<ChannelRouter['decide']>>;
      try {
        decision = await this.channelRouter.decide(
          req.channelMode,
          req.provider,
          req.model,
          apiKey,
          this.deps.providerBaseUrl(req.provider, req.customBaseUrl),
          turnSignal,
        );
      } catch (err) {
        // 探测阶段的取消不应冒泡成 INTERNAL_ERROR（用户自己点的停止不是错误）。
        if (cancel.cancelled) {
          finishCancelled();
          return;
        }
        throw err;
      }
      if (cancel.cancelled) {
        finishCancelled();
        return;
      }
      const runStatus: { value: 'ok' | 'error' } = { value: 'ok' };
      const loopP: RunLoopParams = { sse, session, req, apiKey, budget, usage, firstTokenMs, onFirstToken, runId, decision, executor, contextManager, resolver, breaker, detector, convergence, reportedCircuit, review, reviewCtx, turnSignal, traceId, userMsg, isFallback, status: runStatus, setOccupancy: (value) => { currentOccupancy = value; } };
      if (req.executionMode === 'plan' && config.planDagEnabled) { const host = { insertMessage: (t: string) => { const m = this.deps.messages.insert({ sessionId: session.id, role: 'user' as const, content: t, tokens: estimateTextTokens(t) }); this.deps.sessions.bumpCounters(session.id, 1, m.tokens); return m; }, runLoop: (q: RunLoopParams) => this.runLoop(q), emitStage: (st: AgentRunStage, d: string | null) => sse.emitStage(st, d) }; if (await runPlanBranch(loopP, host)) { traceStatus = runStatus.value; return; } }
      await this.runLoop(loopP);
      traceStatus = runStatus.value;
    } catch (err) {
      // D7：流进行中会话被删除后，级联清理让 messages/tool_calls 的写入触发
      // FOREIGN KEY constraint failed。这不是服务内部故障，而是任务被外部生命周期
      // 终止 —— 必须收口为 aborted，且不能把「外键错误」当成 INTERNAL_ERROR 抛给用户。
      if (!this.sessionExists(session.id)) {
        traceStatus = 'error';
        const detail = '会话已被删除，任务已中止';
        sse.emitStage('aborted', detail);
        this.finish(
          sse, session, 'aborted', budget.iteration, usage, detail,
          undefined, budget.tokenBudget, firstTokenMs(), undefined, budget.startedAt,
        );
        return;
      }
      // FIX: H-1 — 异常路径兜底 finish，避免 RunState 永久停留 running
      this.deps.runState?.finish(runId, 'error', null, usage);
      throw err;
    } finally {
      // 任何出口都必须交还会话槽位，否则后续请求会先空等 35s 再被秒退（AUDIT-004）。
      this.finalizeRun({ runCancel: cancel, controller, session, traceId, traceStatus, isFallback, clientIp, usage });
    }
  }

  /** 主循环：终止判定、压缩、单轮执行与最终答案分发（run 级前奏 + turn 循环两段）。 */
  private async runLoop(p: RunLoopParams): Promise<void> {
    const thinkingLevel = this.resolveThinkingLevel(p);
    const prelude = await this.runPreludeSlots(p, thinkingLevel);
    if (prelude) {
      const state = this.buildLoopState(p, prelude, thinkingLevel);
      await this.runTurnLoop(p, state);
    }
  }

  /** 思考档位三层融合（请求级 > 会话级 > 环境变量 > 默认值(1)）并 clamp；落库只写 clamp 值。 */
  private resolveThinkingLevel(p: RunLoopParams): ThinkingLevel {
    const { req, session } = p;
    // S-7（NEW19）：落库必须是 clamp 后的值。此前存原值（传 9 → DB=9），下次读回越界值；
    // 前端/审计看到 9，只有本函数内被夹住 —— 「内存里合法、证据面非法」。
    // 片6（C-6.4）：这里**只**处理 clamp 值；预算降档不回写 sessions，避免档位漂移。
    const resolved = req.thinkingLevel ?? session.thinking_level ?? config.thinkingLevel;
    const thinkingLevel = clampThinkingLevel(resolved);
    if (req.thinkingLevel !== undefined && thinkingLevel !== session.thinking_level) {
      this.deps.sessions.patch(session.id, { thinkingLevel });
    }
    return thinkingLevel;
  }

  /** Refine → 中止点 → Reasoner → 召回：run 级前奏。取消点已收尾时返回 null。 */
  private async runPreludeSlots(p: RunLoopParams, thinkingLevel: 0 | 1 | 2 | 3): Promise<PreludeSections | null> {
    const { sse, session, req, apiKey, budget, usage, firstTokenMs, runId, isFallback, turnSignal, traceId } = p;
    // ── A：Refine 槽位（可选；缺省不产生任何调用）────────────────────────────
    // 编排细节全部在 run-slots.ts：主循环只拿「任务书段」，不碰提示词与解析（R-3）。
    // 放在 runLoop 开头：此处刚解析出本 run 的 thinkingLevel，且尚未进入 turn 循环。
    const briefSection = await runRefineSlot({
      adapter: this.deps.adapter, sse, runId, message: req.message, provider: req.provider,
      customBaseUrl: req.customBaseUrl, refineProvider: req.refineProvider, refineModel: req.refineModel,
      apiKey, isFallback, thinkingLevel, signal: turnSignal,
      providerBaseUrl: this.deps.providerBaseUrl, runState: this.deps.runState,
      traceId, recordSpan: (span) => this.recordSpan(traceId, span),
    });
    // 取消点：refine 期间用户点停止，turnSignal 已 abort，但 reasoner 仍会完整发一次上游调用。
    // 在 refine 之后、reasoner 之前补一次判定——这里是 runLoop 内最早能拦住 reasoner 的位置。
    if (turnSignal.aborted) {
      this.finish(sse, session, 'aborted', budget.iteration, usage, '任务已被用户中止', undefined, budget.tokenBudget, firstTokenMs(), undefined, budget.startedAt);
      return null;
    }
    // ── C：Reasoner 槽位（可选；未配置 = 不产生任何调用，规划由执行模型自行完成）──────
    // 放在 Refine 之后、首个执行轮之前：先有任务书，再基于它做规划。
    const planSection = await runReasonerSlot({
      adapter: this.deps.adapter, sse, runId, sessionId: session.id, message: req.message, provider: req.provider,
      customBaseUrl: req.customBaseUrl, reasonerProvider: req.reasonerProvider, reasonerModel: req.reasonerModel,
      reasonerBaseUrl: req.reasonerBaseUrl, reasonerApiKey: req.reasonerApiKey,
      apiKey, isFallback, thinkingLevel, signal: turnSignal,
      providerBaseUrl: this.deps.providerBaseUrl, runState: this.deps.runState,
      traceId, breaker: this.slotBreaker, recordSpan: (span) => this.recordSpan(traceId, span),
    });

    // ── 片4：跨会话召回（可选；缺省关闭 = 不检索/不注入/不留证）── 唯一读 config 的点，纯模块只吃显式入参
    const recall = runRecallSlot({
      enabled: config.agentRecallEnabled,
      sessions: this.deps.sessions,
      query: { message: req.message, mode: config.agentRecallQueryMode,
        maxKeywords: config.agentRecallMaxKeywords },
      deviceTokenHash: session.device_token_hash,
      excludeSessionId: session.id,
      maxHits: config.agentRecallMaxHits,
      maxChars: config.agentRecallMaxChars,
      consolidation: recallConsolidationConfig(),
    });
    if (config.agentRecallEnabled) {
      // span 恒定留痕（含零命中）：零命中不进 report，唯 trace 能证明「确实开启且查过」。
      this.recordSpan(traceId, {
        kind: 'update',
        name: 'recall_slot',
        status: recall.failed ? 'error' : 'ok',
        detail: `enabled=true; mode=${recall.mode}; kw=${recall.keywordCount}; hits=${recall.hits}; failed=${recall.failed}`,
      });
      // 仅「命中」或「检索失败」才进 report（零命中与关闭同形）；只落事实，不进 errors。
      if (recall.hits > 0 || recall.failed) {
        void this.deps.runState?.recallInjected(runId, {
          hits: recall.hits,
          chars: recall.chars,
          sessionIds: recall.sessionIds,
          failed: recall.failed,
        });
      }
    }
    return { briefSection, planSection, recall };
  }

  /** run 级循环状态：通道（可降级）、预算、工具表与系统提示（含 π 注入）。 */
  private buildLoopState(p: RunLoopParams, prelude: PreludeSections, thinkingLevel: 0 | 1 | 2 | 3): LoopState {
    const { session, req, budget, decision, isFallback } = p;
    let budgetAdaptCount = 0;
    const state: LoopState = {
      channel: decision.channel,
      degraded: decision.degraded,
      degradedReason: decision.degradedReason,
      thinkingLevel,
      maxTokens: req.maxTokens,
      budgetAdaptCount,
      executedCalls: 0,
      toolDefs: this.selectTools(req.tools),
      systemPrompt: '',
    };
    // 软 token 预算仅作观测与自适应扩展；显式配置的绝对硬闸独立在轮间判定。
    budget.tokenBudget = deriveTokenBudget(decision.capabilities.contextWindow, config.agentTokenBudgetFactor);
    budget.tokenBudgetMax = deriveTokenBudget(decision.capabilities.contextWindow, config.agentTokenBudgetMaxFactor);
    budget.tokenBudgetStep = decision.capabilities.contextWindow;
    // A-01：兜底 Key 单任务 token 预算覆盖软闸（仅 fallback 请求，0 = 沿用软闸）。
    if (isFallback && this.deps.fallbackBudget.perTaskTokenLimit > 0) {
      budget.tokenBudget = Math.min(budget.tokenBudget, this.deps.fallbackBudget.perTaskTokenLimit);
      budget.tokenBudgetMax = Math.min(budget.tokenBudgetMax, this.deps.fallbackBudget.perTaskTokenLimit);
      budget.tokenBudgetStep = Math.min(budget.tokenBudgetStep, Math.max(0, budget.tokenBudgetMax - budget.tokenBudget));
    }
    this.emitMeta(p, state, budget.iteration + 1, null, null);

    // ── π 注入视图：run 级求值，一次 ─────────────────────────────────────────
    // 这里是**唯一求值点**，且在 turn loop 之外。两个理由，缺一不可：
    //
    // 1. 语义：经验集合是**这次 run 的输入**，不是每轮 turn 的输入。若中途
    //    重算，事后就无法回答「这一轮的行为是被哪几条经验影响的」——而这正是
    //    「经验是否有效」唯一的归因依据。经验集合在 run 内必须恒定。
    // 2. 代价：getInjectableView() 要走 judge.effectiveness()（一次
    //    policy_injections × judge_runs 的分组聚合 + 一次深判统计）。10 轮任务
    //    会跑 10 次，而此前每轮只是 getPolicy() 一条 SELECT。
    //
    // 为什么「一次 run 一次求值」不是缓存而是对齐语义粒度：
    //  - 一个 run 期间**没有任何代码写** judge_runs / policy_injections（判决是
    //    run 结束后由 judge() 写入的），所以 effectiveness() 的结果本就不可能变；
    //  - recordInjections 自身按 (session, lesson) 去重，原本每轮调用也只落一次，
    //    移到 run 级后行为等价，还少掉 N-1 次重复的「查已有行」。
    //
    // 不变量：recordInjections 与 buildSystemPrompt 必须吃**同一个数组**。
    // 记账说注入了 N 条、prompt 里却是 M 条，lessonEffectiveness 的 injected
    // 就会系统性失真，经验有效性从此不可信。
    const injection = this.deps.policy?.getInjectableView();
    if (this.deps.judge && injection && injection.lessons.length > 0) {
      this.deps.judge.recordInjections(session.id, injection.version, injection.lessons);
    }
    const policyForPrompt = injection ? { ...injection.policy, lessons: injection.lessons } : undefined;
    // 任务书是 run 级常量：有才拼、无则原样（不得多出空白行/空段）。
    const systemPromptBase = this.withWorkspace(
      buildSystemPrompt(req.taskKind, policyForPrompt, req.executionMode, this.deps.skillLibrary, req.message),
      this.deps.sandboxRoot,
    );
    const playbookSection = runPlaybookStage({ rawMode: config.nodeEnv === 'test' ? 'off' : config.agentPlaybookInject, maxTokens: config.agentPlaybookMaxTokens, relPath: config.agentPlaybookPath, repoRoot: defaultRepoRoot() }, { recordSpan: (detail, degraded) => this.recordSpan(p.traceId, { kind: 'update', name: 'playbook_inject', status: degraded ? 'error' : 'ok', detail }), playbookInjected: (m) => void this.deps.runState?.playbookInjected(p.runId, m) }); // R11：v4.1 手册注入（装配/日志/span 见 playbook-injection.ts）
    const promptParts = [systemPromptBase, playbookSection, prelude.briefSection, prelude.planSection, prelude.recall.section].filter(Boolean);
    state.systemPrompt = promptParts.join('\n\n');
    return state;
  }

  /** meta 事件广播：每次迭代起始 / 通道降级时回传当前 run 的通道与预算。 */
  private emitMeta(p: RunLoopParams, state: LoopState, iteration: number, switchedFrom: string | null, switchReason: string | null): void {
    const { sse, session, req, usage, budget, decision, userMsg } = p;
    sse.emit('meta', {
      sessionId: session.id,
      messageId: userMsg.id,
      provider: req.provider,
      model: req.model,
      channel: state.channel,
      degraded: state.degraded,
      degradedReason: state.degradedReason,
      iteration,
      contextWindow: decision.capabilities.contextWindow,
      tokenBudget: budget.tokenBudget,
      estimatedPromptTokens: usage.promptTokens,
      toolCount: state.toolDefs.length,
      switchedFrom,
      switchReason,
    });
  }

  /** turn 循环：prepare → dispatch，直到终止/终局（收尾统一走 finish/finishWithFinalAnswer）。 */
  private async runTurnLoop(p: RunLoopParams, state: LoopState): Promise<void> {
    for (;;) {
      const prep = await this.prepareTurn(p, state);
      if (prep.kind === 'stop') return;
      if ((await this.dispatchTurn(p, state, prep.view, prep.providerTools)) === 'stop') return;
    }
  }

  /** 单轮预备：预算扩展记账 → 终止判定 → buildView（压缩/占用）→ 降档 → iteration+1。 */
  private async prepareTurn(p: RunLoopParams, state: LoopState): Promise<TurnPrep> {
    const { sse, session, req, budget, usage, runId, firstTokenMs } = p;
    const usedNow = usage.promptTokens + usage.completionTokens;
    const budgetBefore = budget.tokenBudget;
    // R52-C1：软预算扩展生效即记账（旧实现丢弃 extendTokenBudget 返回值、budgetAdjustment 0 调用方 → 报告恒 []）。
    if (extendTokenBudget(budget, usedNow)) {
      void this.deps.runState?.budgetAdjustment(runId, { kind: 'tokens', from: budgetBefore, to: budget.tokenBudget, atStep: budget.iteration + 1, at: Date.now() });
    }
    const term = checkTermination(budget, usedNow);
    if (term.kind === 'stop') {
      if (term.budget) {
        this.deps.runState?.budget(runId, { ...term.budget, triggeredAt: Date.now() });
      }
      this.finish(sse, session, term.finishReason as AgentFinishReason, budget.iteration, usage, term.detail, undefined, budget.tokenBudget, firstTokenMs(), term.budget, budget.startedAt);
      return { kind: 'stop' };
    }

    const providerTools = this.deps.registry.toProviderTools(req.tools, {
      sandboxRoot: this.deps.sandboxRoot,
      mcpConnected: false,
    });
    const view = await p.contextManager.buildView(
      session.id,
      req.provider,
      req.model,
      state.systemPrompt,
      state.channel === 'native' ? providerTools : renderToolCatalogue(state.toolDefs),
    );
    p.setOccupancy?.(view.occupancy);
    // BUGFIX2-A/B：压缩自检失败不再整体回退（旧逻辑在这里直接 finish
    // 'context_full'，把已落盘产物连同会话一起判死）。上下文管理器此时给出的是
    // 「保留当前会话 + 产物」的续跑视图：view.compactionFailed 只作展示，
    // 只有 80% 硬限瘦身后仍然越界（overBudget）才中止**本轮**。
    if (view.overBudget) {
      this.finish(
        sse, session, 'context_full', budget.iteration, usage,
        view.resumeHint ??
          `上下文超出安全上限（约 ${Math.round(view.occupancy * 100)}%），本轮已中止；当前会话与已落盘产物全部保留。建议：拆成更小的子任务后继续`,
        undefined, budget.tokenBudget, firstTokenMs(), undefined, budget.startedAt,
      );
      return { kind: 'stop' };
    }
    this.adaptThinkingDowngrade(p, state);
    budget.iteration += 1;
    return { kind: 'go', view, providerTools };
  }

  /** 片6：预算自动降档（可选；缺省关闭 = 完全不判定）。放在 overBudget 后、iteration++ 前。 */
  private adaptThinkingDowngrade(p: RunLoopParams, state: LoopState): void {
    if (!config.agentBudgetDowngradeEnabled) return;
    const { usage, budget, runId, traceId } = p;
    const usedExec = usage.promptTokens + usage.completionTokens; // 只用执行 usage（DL-08：槽位已分账）
    const next = decideThinkingDowngrade({
      enabled: true,
      ratio: config.agentBudgetDowngradeRatio,
      used: usedExec,
      tokenBudget: budget.tokenBudget,
      current: state.thinkingLevel,
    });
    if (next === null) return;
    const ratio = budget.tokenBudget > 0 ? usedExec / budget.tokenBudget : 0;
    const atStep = budget.iteration + 1;
    void this.deps.runState?.budgetDowngrade(runId, {
      atStep,
      from: state.thinkingLevel,
      to: next,
      ratio,
      reason: `预算使用 ${Math.round(ratio * 100)}% ≥ ${Math.round(config.agentBudgetDowngradeRatio * 100)}%，思考档位下调一档`,
    });
    this.recordSpan(traceId, {
      kind: 'update',
      name: 'thinking_downgrade',
      status: 'ok',
      detail: `step=${atStep}; ${state.thinkingLevel}->${next}; ratio=${ratio.toFixed(2)}`,
    });
    state.thinkingLevel = next;
  }

  /** 单轮执行与分发：runTurn → 降级/重试/终止/最终答案/工具轮；'stop' 表示 run 已收尾。 */
  private async dispatchTurn(p: RunLoopParams, state: LoopState, view: TurnView, providerTools: ProviderTools): Promise<'continue' | 'stop'> {
    const { sse, session, req, apiKey, budget, usage, firstTokenMs, runId, decision, turnSignal, traceId, resolver, executor, breaker, detector, convergence, reportedCircuit, review, reviewCtx, status } = p;
    const turnResult = await this.runTurn({
      sse, session, req, apiKey, messages: view.messages, providerTools, toolDefs: state.toolDefs,
      capabilities: decision.capabilities, turnSignal, channel: state.channel, maxTokens: state.maxTokens, budget, usage,
      budgetAdaptCount: state.budgetAdaptCount, onFirstToken: p.onFirstToken, firstTokenMs, thinkingLevel: state.thinkingLevel,
    });
    if (turnResult.kind === 'degraded') {
      state.channel = 'react';
      state.degraded = true;
      state.degradedReason = turnResult.reason;
      this.emitMeta(p, state, budget.iteration + 1, 'native', state.degradedReason);
      return 'continue';
    }
    if (turnResult.kind === 'retry') {
      state.budgetAdaptCount += 1;
      state.maxTokens = turnResult.maxTokens;
      return 'continue';
    }
    if (turnResult.kind === 'terminated') {
      if (turnResult.error) status.value = 'error';
      return 'stop';
    }
    const turn = turnResult.turn;
    p.setOccupancy?.(writeOccupancyForTurn(view, turn));
    if (turn.toolCalls.length === 0) {
      this.finishWithFinalAnswer({ sse, session, turn, budget, usage, firstTokenMs, executedCalls: state.executedCalls });
      return 'stop';
    }
    const round = await this.executeToolRound({
      sse, session, turn, budget, runId, channel: state.channel, turnSignal, resolver, executor,
      breaker, detector, convergence, reportedCircuit, review, reviewCtx, traceId, usage, firstTokenMs,
    });
    state.executedCalls += turn.toolCalls.length;
    if (round.terminated) return 'stop';
    return 'continue';
  }

  /** 统一的 run 收尾：会话槽位、轨迹、兜底 Key 记账。所有出口都走这里。 */
  private finalizeRun(p: {
    runCancel?: RunCancellation;
    controller?: AbortController;
    session: SessionRow;
    traceId: string | null;
    traceStatus: 'ok' | 'error';
    isFallback: boolean;
    clientIp: string;
    usage: Usage;
  }): void {
    cleanupForgedTools(p.session.id, this.deps.sandboxRoot);
    p.runCancel?.dispose();
    // FIX: M-6 — activeTraces.delete 必须在 release() 之前，否则新 run 启动后
    // 旧 run finally 删掉新 run 的 traceId，观测数据丢失
    if (p.traceId) {
      this.deps.trace?.endTrace(p.traceId, p.traceStatus);
      // 仅删除属于自己的映射：旧 run 的收尾不得删掉后继 run 的 traceId。
      if (this.activeTraces.get(p.session.id) === p.traceId) {
        this.activeTraces.delete(p.session.id);
      }
    }
    this.deps.abortRegistry.release(p.session.id, p.controller);
    // A-01：兜底 Key 用量统一在此记账（含上游中途失败已恢复的部分用量，P0-1）。
    if (p.isFallback && this.deps.fallbackBudget) {
      this.deps.fallbackBudget.recordUsage(p.clientIp, p.usage.promptTokens + p.usage.completionTokens);
    }
    // FIX: M-7 — 释放 approval writers Map 引用，防止泄漏
    this.approvalService.detachWriter(p.session.id);
  }

  /**
   * 执行一轮工具调用：解析 → 快照 → 批量执行 → 证据回填 → 观测回喂 → 收敛判定。
   * 返回 terminated=true 表示已在本方法内 finish()，调用方直接 return。
   */
  private async executeToolRound(p: {
    sse: SseWriter; session: SessionRow; turn: TurnIR; budget: BudgetState; runId: string; channel: Channel;
    turnSignal: AbortSignal; resolver: CallResolver; executor: ToolExecutor; breaker: CircuitBreaker;
    detector: LoopDetector; convergence: ConvergenceDetector; reportedCircuit: Set<string>;
    review: ReviewService | undefined; reviewCtx: ReviewContext; traceId: string | null; usage: Usage;
    firstTokenMs: () => number | null;
  }): Promise<{ terminated: boolean }> {
    const { sse, session, turn, budget, runId, channel, turnSignal, resolver, executor, breaker, detector, convergence, reportedCircuit, review, reviewCtx, traceId, usage, firstTokenMs } = p;
        // ── tool-call turn ─────────────────────────────────────────────────────
        const assistant = insertAssistantToolCallMessage(this.deps, session, turn);

        const resolved = await resolver.resolve(turn.toolCalls, session.id, assistant.id, budget.iteration, channel);
        const { observations, blockedToolName, invalidArgs } = collectCircuitFeedback(resolved, reportedCircuit);
        invalidArgs.forEach((bad, seq) => {
          const record = invalidArgsToolRecord({ ...bad, iteration: budget.iteration }, seq);
          void this.deps.runState?.tool(runId, record).catch((err) => console.warn(`[agent-loop] 参数失败记录落库失败 runId=${runId}:`, err));
        });
        if (blockedToolName) {
          this.finish(sse, session, 'circuit_open', budget.iteration, usage, `工具 ${blockedToolName} 已熔断，任务中止`, undefined, budget.tokenBudget, firstTokenMs(), undefined, budget.startedAt);
          return { terminated: true };
        }
        // AUDIT-003: the task-level cancellation source must reach every handler
        // (`ctx.signal`), or "stop" cannot cancel an already-approved write.
        //
        // ── 工作区快照：本轮文件修改前自动捕获 ────────────────────────────────
        // 拍的是「本轮将被写入的文件」，不是整个工作区：快照是安全网，不是备份系统。
        // 捕获失败不得阻断任务 —— 安全网自己出问题不能把主流程带崩。
        const filesToSnapshot = selectFilesToSnapshot(resolved.items);
        // 新建文件执行前不存在，capture 拍不到；执行后按这份清单补 create 记录。
        const createdFiles = selectCreatedFiles(resolved.items);
        // disabled 时不尝试 capture——否则 CheckpointDisabledError 被 catch 后打 warn 噪声日志
        if (filesToSnapshot.length > 0 && this.deps.checkpoint?.enabled) {
          try {
            await this.deps.checkpoint?.capture(session.id, {
              files: filesToSnapshot,
              runId,
              step: budget.iteration,
              toolCallIds: resolved.items.map((item) => item.toolCall.call_id),
            });
          } catch (err) {
            console.warn('[checkpoint] 快照捕获失败，继续执行本轮工具:', err instanceof Error ? err.message : err);
            reportCheckpointFailure(this.deps.runState, runId, 'before', err); // B′：失败不得静默（进 errors/degraded）
          }
        }
        this.deps.runState?.stage(runId, 'tool_call', `${resolved.items.length} 个调用`);
        // B：本轮开始前的 RunState 快照偏移，用于生成本轮「真实差异」签名。
        const stateBeforeTurn = this.deps.runState?.get(runId);
        const toolOffset = stateBeforeTurn?.tools.length ?? 0;
        const fileOffset = stateBeforeTurn?.fileChanges.length ?? 0;
        // A：工具调用次数是**观测值**（绝对硬闸只限迭代/墙钟/token），
        // 但必须在执行前记账——批次抛错（取消/内部异常）时若放在 await 之后，
        // 一次失败批次在观测上就等于「没调用过」，与「不伪造证据」相悖。
        budget.toolCallsUsed += resolved.items.length;
        const outcomes = await executeBatchGuarded(executor, resolved.items, turnSignal, this.deps.toolCalls, sse, budget.totalBudgetMs);

        // ── 执行后回填证据链（before/after + diff）─────────────────────────
        // 只对「本轮有写前快照」的工具做；失败不阻断主流程。
        let afterFiles: Array<{ path: string; added: number; removed: number; preview: string }> = [];
        let afterCheckpointId: string | null = null;
        if (filesToSnapshot.length > 0 && this.deps.checkpoint?.enabled) {
          try {
            const after = await this.deps.checkpoint.captureAfter(runId, budget.iteration, {
              files: filesToSnapshot,
              createdFiles,
              sessionId: session.id,
              toolCallIds: resolved.items.map((item) => item.toolCall.call_id),
            });
            if (after) {
              afterCheckpointId = after.checkpointId;
              afterFiles = after.files.map((f) => ({
                path: f.path,
                added: f.added,
                removed: f.removed,
                preview: f.diff.slice(0, 600),
              }));
              for (const f of after.files) {
                this.deps.runState?.fileChange(runId, {
                  path: f.path,
                  step: budget.iteration,
                  checkpointId: after.checkpointId,
                  beforeSha256: f.beforeSha256,
                  afterSha256: f.afterSha256,
                  added: f.added,
                  removed: f.removed,
                });
              }
            }
          } catch (err) {
            console.warn('[checkpoint] 执行后回填失败:', err instanceof Error ? err.message : err);
            reportCheckpointFailure(this.deps.runState, runId, 'after', err); // B′：同上
          }
        }
        let loopAbort = false;
        for (const item of resolved.items) {
          const outcome = outcomes.get(item.toolCall.call_id);
          if (!outcome) { observations.push({ callId: item.toolCall.call_id, content: '【系统提示】本批次前序调用失败，该调用未执行（未真正调用工具）' }); continue; } // P-19：executeBatch 失败即停会让后续 chunk 无回执，缺这条会触发上游 400
          if (outcome.status === 'success') breaker.recordSuccess(item.toolCall.tool_name);
          else if (outcome.status === 'failed' || outcome.status === 'timeout') breaker.recordFailure(item.toolCall.tool_name);

          // 工具动作 span：只记工具名/成败/call_id，不记参数与返回体（长期留存，可能含密钥）。
          this.recordSpan(traceId, {
            kind: 'act',
            name: item.toolCall.tool_name,
            status: outcome.status === 'success' ? 'ok' : 'error',
            detail: `call=${item.toolCall.call_id}`, // 与 tool_calls/tool_results（sha256、artifact）的连接键
          });

          // RunState：每次工具调用的结构化记录（不含参数正文）。
          const effect = item.verdict.effect ?? null;
          this.deps.runState?.tool(runId, {
            callId: item.toolCall.call_id,
            name: item.toolCall.tool_name,
            iteration: budget.iteration,
            status:
              outcome.status === 'pending' || outcome.status === 'running'
                ? 'failed'
                : outcome.status,
            startedAt: Date.now(),
            durationMs: 0,
            risk: item.verdict.risk,
            approvalMode: item.verdict.approvalMode,
            effectReversible: effect ? effect.reversible : null,
            resultSummary: outcome.summary ? outcome.summary.slice(0, 200) : null,
            errorCode: outcome.errorKind ?? null, argsDigest: digestToolArgs(item.args),
          });

          // 可逆操作：默认放行，执行后出「结果审」卡（diff + 撤销 + 复核回填）。
          if (effect?.reversible && outcome.status === 'success') {
            const itemDiffs = afterFiles.filter((f) => effect.items.some((it) => it.path === f.path));
            sse.emit('result_review', {
              callId: item.toolCall.call_id,
              name: item.toolCall.tool_name,
              status: outcome.status,
              effect,
              runId,
              step: budget.iteration,
              checkpointId: afterCheckpointId,
              undoAvailable: Boolean(afterCheckpointId),
              diff: itemDiffs,
              review: null,
              reviewPending: Boolean(review),
            });
            // 复核并行回填：不阻塞主流程；结论到达后单独发 review_result。
            if (review) {
              const facts: ReviewFacts = buildReviewFacts(
                item,
                effect,
                outcome.summary,
                budget.iteration,
                itemDiffs,
              );
              void review
                .review(facts, reviewCtx, 'async', turnSignal)
                .then((result) => {
                  this.deps.runState?.addReviewCost(
                    runId,
                    result.usage.promptTokens,
                    result.usage.completionTokens,
                  );
                  sse.emit('review_result', { callId: item.toolCall.call_id, result });
                })
                .catch((err) => {
                  /* 复核是旁路能力：失败不连累主流程，ReviewResult 内已记原因 */
                  console.warn('[agent-loop] 复核失败（旁路，不连累主流程）:', String(err));
                });
            }
          }

          const verdict = detector.record(item.toolCall.tool_name, item.args);
          let content = outcome.observation;
          if (verdict.kind === 'warn') content = `【系统提示】${verdict.message}\n${content}`;
          if (verdict.kind === 'abort') {
            loopAbort = true;
            content = `【系统提示】${verdict.message}`;
          }
          observations.push({ callId: outcome.callId, content });
        }

        // Every tool_call gets exactly one role:tool message (upstream 400 guard).
        for (const observation of observations) {
          const row = this.deps.messages.insert({
            sessionId: session.id,
            role: 'tool',
            content: observation.content,
            toolCallId: observation.callId,
            tokens: estimateTextTokens(observation.content),
          });
          this.deps.sessions.bumpCounters(session.id, 1, row.tokens);
        }

        if (loopAbort) {
          this.finish(sse, session, 'aborted', budget.iteration, usage, '检测到循环调用，任务已中止', undefined, budget.tokenBudget, firstTokenMs(), undefined, budget.startedAt);
          return { terminated: true };
        }

        // FIX: M-1 — 收敛判定前检查 budget.aborted，中止任务不得误报为"收敛"
        if (budget.aborted) {
          this.finish(sse, session, 'aborted', budget.iteration, usage, '任务已被用户中止', undefined, budget.tokenBudget, firstTokenMs(), undefined, budget.startedAt);
          return { terminated: true };
        }

        // B：收敛判定 —— 只读 RunState 相邻轮差异，模型自述不参与。
        const conv = checkConvergence({
          runState: this.deps.runState,
          runId,
          convergence,
          toolOffset,
          fileOffset,
          rounds: config.agentConvergenceRounds,
        });
        if (conv.kind) {
          this.finish(
            sse, session, conv.kind, budget.iteration, usage, conv.message, undefined, budget.tokenBudget, firstTokenMs(), undefined, budget.startedAt, true,
            conv.kind === 'stalled' ? conv.stallCause : undefined,
          );
          return { terminated: true };
        }
    return { terminated: false };
  }

  /** 最终答案轮的收尾：空响应分型、截断标记、落库与 finish。 */
  private finishWithFinalAnswer(p: {
    sse: SseWriter;
    session: SessionRow;
    turn: TurnIR;
    budget: BudgetState;
    usage: Usage;
    firstTokenMs: () => number | null; executedCalls: number;
  }): void {
    const { sse, session, turn, budget, usage, firstTokenMs, executedCalls } = p;
          // 两种不可交付的终局：无正文/推理，以及只有推理却 stop。
          // 不能以计费 token 或 reasoning 代替用户可见的最终答案。
          const problem = finalAnswerProblem(turn);
          const billed = turn.usage.completionTokens ?? 0;
          if (problem) {
            const message = problem === 'UPSTREAM_NO_ANSWER'
              ? '上游只返回推理、未返回正文或工具调用；任务未完成，请检查模型/通道后重试'
              : billed === 0
                ? '上游返回空响应（无正文/无推理/无工具调用，0 token）'
                : `上游返回空响应（无正文/无推理/无工具调用，但计费 ${billed} token）`;
            sse.emitStage('upstream_empty', message);
            sse.emit('error', { code: problem, message, retryable: true });
            this.closeFailedRun(sse, session, problem, message, budget, usage, firstTokenMs());
            return;
          }

          // 截断必须可见：finish_reason=length 时正文被 max_tokens 砍断，
          // 之前一律记成 'stop'，于是「写了一半」和「写完收工」看起来一样。
          const truncated = turn.finishReason === 'length';
          let detail = truncated
            ? '输出达到 max_tokens 上限被截断（finish_reason=length），这一轮没有产生工具调用'
            : undefined;
          // 零工具却宣称「已执行/已通过」：没有工具结果与落盘证据可核验，标注为待复核。
          const claim = unverifiedExecutionClaim(turn.text, executedCalls);
          if (claim) detail = detail ? `${detail}；${claim}` : claim;
          const assistant = this.deps.messages.insert({
            sessionId: session.id,
            role: 'assistant',
            content: turn.text,
            reasoningContent: turn.reasoning || null,
            segmentsJson: JSON.stringify([{ type: 'text', text: turn.text }]),
            finishReason: truncated ? 'length' : 'stop',
            usageJson: JSON.stringify(turn.usage),
            // 体积口径含推理（此前只算正文，reasoning_content 被整段漏记）
            tokens: estimateAssistantTokens(turn.text, turn.reasoning, null),
          });
          this.deps.sessions.bumpCounters(session.id, 1, assistant.tokens);
          this.finish(sse, session, 'stop', budget.iteration, usage, detail, assistant.id, budget.tokenBudget, firstTokenMs(), undefined, budget.startedAt);
          return;
  }

  /**
   * 从本轮工具调用里挑出「本轮将被改动的文件」路径，作为快照白名单。
   * 逻辑见模块级 `selectFilesToSnapshot`（纯函数，可直接单测）。
   */
  /**
   * 跑一轮上游调用：native/react 分支、工具参数被拒时降级、空响应抬预算重试。
   * 不在这里写最终答案或执行工具——那是 run() 的下一步。
   */
  private async runTurn(p: {
    sse: SseWriter; session: SessionRow;
    req: AgentRunRequest; apiKey: string;
    messages: Awaited<ReturnType<ContextManager['buildView']>>['messages'];
    providerTools: ReturnType<ToolRegistry['toProviderTools']>;
    toolDefs: ToolDefinition[];
    capabilities: Awaited<ReturnType<ChannelRouter['decide']>>['capabilities'];
    turnSignal: AbortSignal; channel: Channel; maxTokens: number;
    budget: BudgetState; usage: Usage; budgetAdaptCount: number;
    onFirstToken: (kind: 'reasoning' | 'content') => void; firstTokenMs: () => number | null;
    thinkingLevel: 0 | 1 | 2 | 3;
  }): Promise<
    | { kind: 'turn'; turn: TurnIR }
    | { kind: 'degraded'; reason: string }
    | { kind: 'retry'; maxTokens: number }
    | { kind: 'terminated'; error?: boolean }
  > {
    const { sse, session, req, apiKey, messages, providerTools, toolDefs, capabilities, turnSignal, channel, maxTokens, budget, usage, budgetAdaptCount, onFirstToken, firstTokenMs, thinkingLevel } = p;
    let turn: TurnIR;
    try {
      turn = channel === 'native'
        ? await runNativeTurn({
            adapter: this.deps.adapter,
            providerId: req.provider,
            baseUrl: this.deps.providerBaseUrl(req.provider, req.customBaseUrl),
            apiKey,
            model: req.model,
            messages,
            tools: providerTools,
            temperature: req.temperature,
            maxTokens,
            capabilities,
            sse,
            signal: turnSignal,
            onResponseStart: () => sse.emitStage('upstream_first_byte'),
            onFirstToken,
            thinkingLevel,
          })
        : await runReactTurn({
            adapter: this.deps.adapter,
            providerId: req.provider,
            baseUrl: this.deps.providerBaseUrl(req.provider, req.customBaseUrl),
            apiKey,
            model: req.model,
            messages,
            tools: toolDefs,
            temperature: req.temperature,
            maxTokens,
            capabilities,
            sse,
            signal: turnSignal,
            onResponseStart: () => sse.emitStage('upstream_first_byte'),
            onFirstToken,
            thinkingLevel,
          });
    } catch (err) {
      const partial = (err as { partialUsage?: Usage }).partialUsage;
      if (partial) {
        usage.promptTokens += partial.promptTokens;
        usage.completionTokens += partial.completionTokens; this.deps.budgetAuthority?.noteTurnTokens(session.id, partial.promptTokens + partial.completionTokens); // R36-C2：中途失败但已计费的部分用量同样进熔断窗口（此前漏采样）
      }
      if (budget.aborted) {
        sse.emitStage('aborted', '任务已被用户中止');
        this.finish(sse, session, 'aborted', budget.iteration, usage, '任务已被用户中止', undefined, budget.tokenBudget, firstTokenMs(), undefined, budget.startedAt);
        return { kind: 'terminated' };
      }
      if (channel === 'native' && ChannelRouter.shouldDegrade(err)) {
        budget.iteration -= 1;
        return { kind: 'degraded', reason: '上游拒绝 tools 参数，已自动切换提示词解析模式' };
      }
      // 纯分类外提到 agent-turn-catch.ts（方案 A）；发帧、落库与降级判定仍留在本方法。
      const cls = handleTurnCatch({ err });
      sse.emitStage(cls.stage, cls.message);
      sse.emit('error', { code: cls.code, message: cls.message, retryable: cls.retryable });
      this.closeFailedRun(sse, session, cls.code, cls.message, budget, usage, firstTokenMs());
      return { kind: 'terminated', error: true };
    }

    usage.promptTokens += turn.usage.promptTokens;
    usage.completionTokens += turn.usage.completionTokens; this.deps.budgetAuthority?.noteTurnTokens(session.id, turn.usage.promptTokens + turn.usage.completionTokens); // R35-C1：每轮采样（窗口内高消耗过半 → 熔断 open）

    // A-17：正文被 length 截断。空正文（reasoning 烧光）无锚点可续→纯放大重跑、不落空锚点；非空正文走 A-16 续写锚点（接着已落盘正文续写、不要从头）。
    const empty = isReasoningOnlyTruncation(turn);
    if (empty ? budgetAdaptCount < OUTPUT_BUDGET_MAX_RETRIES : shouldRetryTruncated(turn, budgetAdaptCount, OUTPUT_BUDGET_MAX_RETRIES)) {
      const next = adaptOutputBudget(maxTokens);
      if (empty) sse.emitStage('budget_adapted', `正文为空（reasoning 独占预算，length）：放大到 ${next} 重跑、不落空续写锚点（第 ${budgetAdaptCount + 1}/${OUTPUT_BUDGET_MAX_RETRIES} 次）`);
      else persistContinuation({ messages: this.deps.messages, sse, sessionId: session.id, turn, next, retryCount: budgetAdaptCount, maxRetries: OUTPUT_BUDGET_MAX_RETRIES, estimateTokens: (t, r) => estimateAssistantTokens(t, r, null), bumpCounters: (n, t) => this.deps.sessions.bumpCounters(session.id, n, t) });
      budget.iteration -= 1;
      return { kind: 'retry', maxTokens: next };
    }
    // 放大次数用尽仍被截断：明确诊断，不把半截正文静默当完整答案。
    if (turn.finishReason === 'length' && turn.toolCalls.length === 0) {
      sse.emitStage('budget_adapted', `次数用尽：已续写放大 ${OUTPUT_BUDGET_MAX_RETRIES} 次仍被 length 截断，返回已落盘正文（非完整答案）`);
    }

    return { kind: 'turn', turn };
  }

  /**
   * 记录一条 span（观测面专用）。
   *
   * 三重防护，保证埋点永远不影响主流程：
   *   ① 没有 traceId 或未接入轨迹服务 → 直接返回；
   *   ② TraceService 内部对未启用与非法 kind 返回 null，不抛错；
   *   ③ 这里再兜一层 try/catch —— 万一观测侧出现未预期异常，
   *      也只留告警，不让任务因埋点失败。
   */
  private recordSpan(
    traceId: string | null | undefined,
    span: {
      kind: TraceSpanKind;
      name: string;
      status?: 'ok' | 'error';
      detail?: string;
      durationMs?: number;
    },
  ): void {
    if (!traceId || !this.deps.trace) return;
    try {
      this.deps.trace.recordSpan(traceId, span);
    } catch (err) {
      console.warn('[trace] span 记录失败:', err instanceof Error ? err.message : err);
    }
  }

  /** Used by the controller for pre-header session validation. */
  sessionExists(sessionId: string): boolean {
    return this.deps.sessions.get(sessionId) !== undefined;
  }

  /**
   * 追加工作目录声明。sandboxRoot 为空时原样返回，保持未配置沙箱时的历史行为。
   *
   * 放在这里而不是改 buildSystemPrompt 的签名：那个函数被多处测试直接调用，
   * 改签名会波及一批与本问题无关的用例；而「告诉模型它在哪」本质上是运行时
   * 上下文，属于 loop 的职责。
   */
  private withWorkspace(systemPrompt: string, sandboxRoot: string): string {
    if (!sandboxRoot) return systemPrompt;
    return `${systemPrompt}\n\n${buildRuntimeSections(sandboxRoot)}`;
  }

  private selectTools(names?: string[]): ToolDefinition[] {
    const all = this.deps.registry.list();
    if (!names || names.length === 0) return all;
    return names.map((name) => this.deps.registry.get(name)).filter((def): def is ToolDefinition => def !== undefined);
  }

  /** AC-10 resume support: re-executes the target step with overridden arguments. */
  private async reExecuteStep(
    req: AgentRunRequest,
    target: ToolCallRow,
    executor: ToolExecutor,
    signal?: AbortSignal,
  ): Promise<void> {
    const def = this.deps.registry.get(target.tool_name);
    if (!def) {
      // P2-6: run() already deleted the original role:tool message
      // (deleteAfter), so exiting silently here leaves the assistant message
      // carrying tool_calls with no matching tool result — the next turn goes
      // upstream with an orphaned call and dies on HTTP 400.
      this.insertResumeToolFailure(target, `工具 ${target.tool_name} 已不在注册表中，无法重放该步骤`);
      return;
    }
    let args: Record<string, unknown>;
    try {
      args = req.overrideArguments ?? (JSON.parse(target.args_json) as Record<string, unknown>);
    } catch {
      args = {};
    }
    const gate = runGateway(def, args, {
      sandboxRoot: this.deps.sandboxRoot,
      allowedDirs: this.deps.sandboxPermissions?.allowDirs ?? [],
      exemptions: this.deps.sandboxPermissions?.autoApprove,
      checkpointEnabled: this.deps.checkpoint?.enabled, contractGate: this.deps.contractAuthority?.gateFor(target.session_id, def.name, args), budgetGate: this.deps.budgetAuthority?.gateFor(target.session_id, def.name, args),
    });
    if (!gate.ok) {
      // P2-6: same orphaned-call hazard as above (security denial path).
      this.insertResumeToolFailure(target, `工具 ${target.tool_name} 被安全策略拒绝：${gate.message}`);
      return;
    }
    const digest = argsDigest(gate.args);
    const row = this.deps.toolCalls.insert({
      sessionId: target.session_id,
      messageId: target.message_id,
      callId: target.call_id,
      toolName: target.tool_name,
      toolWireName: target.tool_wire_name,
      displayName: target.display_name,
      category: target.category,
      source: target.source,
      risk: gate.verdict.risk,
      approvalMode: gate.verdict.approvalMode,
      channel: target.channel as 'native' | 'react',
      iteration: target.iteration,
      argsJson: JSON.stringify(gate.args),
      argsDigest: digest,
    });
    const outcomes = await executor.executeBatch([
      {
        toolCall: row,
        definition: def,
        args: gate.args,
        digest,
        verdict: gate.verdict,
        channel: target.channel as 'native' | 'react',
        iteration: target.iteration,
      },
    ], signal);
    const outcome = outcomes.get(row.call_id);
    if (outcome) {
      const m = this.deps.messages.insert({
        sessionId: target.session_id,
        role: 'tool',
        content: outcome.observation,
        toolCallId: outcome.callId,
        tokens: estimateTextTokens(outcome.observation),
      }); this.deps.sessions.bumpCounters(target.session_id, 1, m.tokens);
    }
  }

  /**
   * P2-6: feeds back one role:tool failure message for a resume step that
   * could not be replayed at all. Guarantees the upstream invariant "every
   * assistant tool_calls entry has exactly one tool result" even when the
   * rewind deleted the original answer and no new execution happened.
   */
  private insertResumeToolFailure(target: ToolCallRow, message: string): void {
    const m = this.deps.messages.insert({
      sessionId: target.session_id,
      role: 'tool',
      content: message,
      toolCallId: target.call_id,
      tokens: estimateTextTokens(message),
    }); this.deps.sessions.bumpCounters(target.session_id, 1, m.tokens);
  }

  /** D2（NEW19）：失败终局唯一出口 —— 落 RunState.error + finish(emitTerminal=false)，空响应/上游错误共用。 */
  private closeFailedRun(
    sse: SseWriter, session: SessionRow, code: 'UPSTREAM_TIMEOUT' | 'UPSTREAM_ERROR' | 'UPSTREAM_EMPTY' | 'UPSTREAM_NO_ANSWER',
    message: string, budget: BudgetState, usage: Usage, firstTokenMs: number | null,
  ): void {
    if (sse.runId && this.deps.runState) {
      this.deps.runState.error(sse.runId, { code, kind: code === 'UPSTREAM_TIMEOUT' ? 'timeout' : 'error', message, at: Date.now() });
    }
    this.approvalService.abortSession(session.id);
    this.finish(sse, session, 'stream_interrupted', budget.iteration, usage, message,
      undefined, budget.tokenBudget, firstTokenMs, undefined, budget.startedAt, false);
  }

  private finish(
    sse: SseWriter,
    session: SessionRow,
    finishReason: AgentFinishReason,
    iteration: number,
    usage: { promptTokens: number; completionTokens: number },
    detail?: string,
    messageId?: string,
    tokenBudget?: number,
    firstTokenMs?: number | null,
    budgetHit?: BudgetHit,
    runStartedAt?: number,
    /** false = 只收口 DB/RunState（错误分支已单独发 error 帧），不再补 done 帧。 */
    emitTerminal = true, stallCause?: import('../../types/run-state.js').StallCause,
  ): void {
    // 本任务 forge 的义肢在 Judge/汇报之前回收；能力库 .codelens 不动。
    cleanupForgedTools(session.id, this.deps.sandboxRoot);
    finishRun(
      {
        sse,
        session,
        deps: {
          runState: this.deps.runState,
          checkpoint: this.deps.checkpoint,
          sessions: this.deps.sessions,
          toolCalls: this.deps.toolCalls,
        },
        approvalService: this.approvalService,
        reportedRuns: this.reportedRuns,
        nonMeasureSessions: this.nonMeasureSessions,
        measureSampleCounts: this.measureSampleCounts,
        maybeDepositLesson: (s, reason, it, u, budget, hit, started) =>
          this.maybeDepositLesson(s, reason, it, u, budget, hit, started),
        detail, stallCause,
        messageId,
        tokenBudget,
        firstTokenMs,
        budgetHit,
        runStartedAt,
        emitTerminal,
        traceId: this.activeTraces.get(session.id) ?? null,
      },
      finishReason,
      iteration,
      usage,
    );
  }

  /**
   * 闭环生产者：任务结束时把判决 r 折算成 π 增量（r → π'）。
   *
   * 有判据塔时 r 来自 Judge：结构化、可追溯（source_judgment 指向 run id），
   * 且 inconclusive（覆盖不足）不会凭空生成经验 —— 不知道错在哪就不该乱学。
   * 无判据塔时退化为按工具失败计数沉积，即历史行为。
   */
  private maybeDepositLesson(
    session: SessionRow,
    finishReason: AgentFinishReason,
    iteration: number,
    usage: { promptTokens: number; completionTokens: number },
    tokenBudget: number,
    budgetHit?: BudgetHit,
    runStartedAt?: number,
  ): void {
    maybeDepositLesson({
      deps: {
        policy: this.deps.policy,
        judge: this.deps.judge,
        monotonicGate: this.deps.monotonicGate,
        toolCalls: this.deps.toolCalls,
      },
      callbacks: {
        activeTraces: this.activeTraces,
        nonMeasureSessions: this.nonMeasureSessions,
        recordSpan: (traceId, span) => this.recordSpan(traceId, span),
        runRsiBridge: (sessionId, run, traceId) => this.runRsiBridge(sessionId, run, traceId),
      },
      session,
      finishReason,
      iteration,
      usage,
      tokenBudget,
      budgetHit,
      runStartedAt,
    });
  }

  /**
   * RSI 旁路对账：消费同一次 Judge 判决，生成跨代四态 verdict 并落审计表。
   *
   * 为什么是 async + void：spawn krsi 有 IO + subprocess 成本，放 run 收尾的同步路径
   * 里会让 SSE done 事件卡一下。fire-and-forget，靠 RsiBridgeService 内部 catch。
   *
   * 跳过条件（返回空 promise）：
   *   - rsi 没注入（内存库 / 没开 L1）
   *   - 本轮 verdict 没有 runId（Judge 自己判成 inconclusive 但没写行 —— 不应该发生，
   *     以防万一还是跳）
   */
  private runRsiBridge(
    sessionId: string,
    run: { verdicts: import('../judge/types.js').CriterionVerdict[]; runId?: number },
    traceId: string | null,
  ): void {
    if (!this.deps.rsi) return;
    if (!run.runId || run.runId <= 0) return;
    // 采样次数：测量轮由请求带入（>1 = 把最近 N 次同探针判决取均值）。
    const samples = this.measureSampleCounts.get(sessionId) ?? 1;

    // session-scoped generation 由 RsiBridgeService 自己算（基于 policy_rsi_runs 表），
    // 这里只传 hint（0 即可），彻底和 PolicyRepository 解耦。
    const db = (this.deps as { db?: import('../../repositories/db.js').Db }).db;
    void this.deps.rsi
      .compare(sessionId, 0, run.verdicts, run.runId, samples, traceId)
      .then(async (result) => {
        // 轨迹里记一笔：improved=ok，其他状态也 ok（都是有效判定，不区分 ok/error）
        // 但 error 单独标 error —— 它表示桥接自身故障，不是 RSI 判定结果
        this.recordSpan(traceId, {
          kind: 'judge', // 复用 judge span kind（它也是判决类行为）
          name: `RSI 对账（session内最新代）`,
          status: result.state === 'error' ? 'error' : 'ok',
          detail: `verdict=${result.state}${result.exitCode !== null ? ` exit=${result.exitCode}` : ''}`,
        });
        recordShadowAudit({ db, sessionId, result, traceId, recordSpan: (t, s) => this.recordSpan(t, s) });

        // ── LLM 归因：not_improved / refused / undecidable 时触发（improved/skipped/error 不触发）──
        // 归因经验直接写 policy_injections 作为 π'，下一轮 run 会被 getInjectableView() 喂进 prompt。归因失败 catch 住不阻断主流程。
        const needsAttribution = ['not_improved', 'refused', 'undecidable'].includes(result.state);
        const hasCreds =
          !!this.deps.rsiAttributorApiKey &&
          !!this.deps.rsiAttributorBaseUrl &&
          !!this.deps.rsiAttributorModel;
        if (needsAttribution && hasCreds && db) {
          try {
            const { attributeDegradation } = await import('../rsi/rsi-attributor.js');
            // generation 对归因不是必需——policy_injections 用 policy_version 字段写，
            // 真实 session 的 policy 版本由 UpdateService.applyFromJudge 管理；
            // 我们这里传 1 只是满足类型，归因的关键输入是 result.reasons + run.verdicts
            const attrOut = await attributeDegradation({
              db,
              sessionId,
              // 审计表里的 policy_version 要写真实的 π 版本号，否则看板上
              // 「这条经验属于哪一版策略」永远指向 1，无法回溯。
              generation: this.deps.policy?.currentVersion() ?? 0,
              runVerdicts: run.verdicts,
              rsiResult: result,
              apiKey: this.deps.rsiAttributorApiKey!,
              baseUrl: this.deps.rsiAttributorBaseUrl!,
              model: this.deps.rsiAttributorModel!,
            });
            // 轨迹里再记一笔归因结果
            this.recordSpan(traceId, {
              kind: 'update',
              name: `RSI 归因`,
              status: attrOut.wroteRow ? 'ok' : (attrOut.failure ? 'error' : 'ok'),
              detail: attrOut.wroteRow
                ? `归因已落库: ${attrOut.lesson?.slice(0, 60) ?? ''}`
                : attrOut.failure ?? '无输出',
            });

            // ── 闭环最后一环：把归因经验真正并入 π' ────────────────────────
            // policy_injections 只是审计表；UpdateService.getPolicy() 只读
            // policy_versions。只写审计表的话，这条经验下一轮的 system prompt
            // 里根本不会出现 —— 那就是宣言点名的「r 没有真的改变 π'」。
            // 只有写进 policy_versions，getInjectableView() 才会把它注入下一次 Act。
            if (attrOut.wroteRow && attrOut.lesson && this.deps.policy) {
              try {
                const next = this.deps.policy.applyUpdate(
                  { addLessons: [attrOut.lesson] },
                  `rsi:${result.state}:${attrOut.lesson.slice(0, 48)}`,
                );
                this.recordSpan(traceId, {
                  kind: 'update',
                  name: `RSI 经验入 π`,
                  status: 'ok',
                  detail: `π' 现有 ${next.lessons.length} 条经验（下一轮 Act 会注入）`,
                });
              } catch (err) {
                console.warn('[rsi-attributor] 归因经验写入 π 失败:', err instanceof Error ? err.message : err);
              }
            }
          } catch (err) {
            console.warn('[rsi-attributor] 归因异常:', err instanceof Error ? err.message : err);
          }
        }
      })
      .catch((err) => {
        // 理论上 RsiBridgeService 内部已经 catch 了，但万一构造函数抛了
        console.warn('[rsi-bridge] 未预期异常（主路径兜底）:', err instanceof Error ? err.message : err);
      });
  }
}
