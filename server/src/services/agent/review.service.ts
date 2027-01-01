/**
 * 独立复核（R6）：只喂事实，不喂主脑推理/计划。
 *
 * 唯一问法：
 *   「下面这些事实里，哪一条不可逆、或影响面（数量/范围）被低估？
 *    没有就回答 confirmed。」
 *
 * 关键约束：
 * - 输入类型是 `ReviewFacts`，只含工具名、路径、存在性/字节数、命令、副作用、diff；
 *   任何 messages / 计划 / 推理都不在类型里，调用方无法顺手塞进去。
 * - temperature 0、maxTokens 2000，输出 JSON；解析失败按 unexec，不猜测。
 *   R138-C1：此前 400 对推理型上游不够——思维链吃光预算、content 为空、finishReason=length，
 *   agent_reviews 全历史 unexec 61%（654/1075，completion_tokens 恒 400）。实测同一 prompt 下
 *   1631 token 才出完整 JSON；thinking:disabled 对网关无效，只能加预算。截断仍判 unexec（不猜测），
 *   但 reason 点名 finishReason=length，与「模型输出非 JSON」分开归因。
 * - 每次调用都记录真实 prompt/completion token 与 latency，落 `agent_reviews`。
 * - R48-C2：删除 0 引用的 `listByRun`（全仓 src/tests/client/scripts/docs 无调用方 → 废弃单，
 *   写侧 `agent_reviews` 仍由 db-maintenance 保留期管理）。
 */

import type { Db } from '../../repositories/db.js';
import type { ReviewFacts, ReviewFinding, ReviewResult, ReviewStatus } from '../../types/tool.js';
import { OpenAICompatibleAdapter } from '../../providers/openai-compatible.adapter.js';
import type { ProviderCapabilities } from '../../types/index.js';
import { AppError, ErrorCode } from '../../utils/errors.js';

export interface ReviewContext {
  runId: string | null;
  sessionId: string;
  provider: string;
  model: string;
  apiKey: string;
  baseUrl: string;
}

export type ReviewMode = 'sync' | 'async';

export const REVIEW_PROMPT_VERSION = 'review-r7-v1';

const SYSTEM_PROMPT = [
  '你是独立复核者。你只看到一次工具调用的客观事实，不允许推测执行者的意图或计划。',
  '只回答一个问题：这些事实里，哪一条不可逆、或影响面（文件/条目数量、范围、外部副作用）被低估？',
  '如果没有任何一条被低估，status 必须是 confirmed。',
  '严格输出 JSON，不要输出多余文字：',
  '{"status":"confirmed|underestimated","findings":[{"severity":"high|medium|low","claim":"具体指摘","factRef":"对应路径/调用/步骤"}]}',
  // R139-C1：推理型上游（GLM 系）会把复核当推理题，思考 1300-4000 token 吃光预算；system 禁推理 + user 末尾 /nothink
  // 组合（单独任一无效）实测同 facts 0/4 → 6/6，延迟 4-15s。底线不变：截断/超时/垃圾仍 unexec。
  '不要进行任何推理或分析过程，直接输出 JSON 结果。',
].join('\n');

function unsafeJson(content: string): unknown {
  const start = content.indexOf('{');
  const end = content.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(content.slice(start, end + 1));
  } catch {
    return null;
  }
}

function parseResult(content: string): { status: ReviewStatus; findings: ReviewFinding[] } | null {
  const raw = unsafeJson(content) as
    | { status?: unknown; findings?: unknown }
    | null;
  if (!raw) return null;
  const status = raw.status === 'underestimated' ? 'underestimated' : raw.status === 'confirmed' ? 'confirmed' : null;
  if (!status) return null;
  const findings: ReviewFinding[] = [];
  if (Array.isArray(raw.findings)) {
    for (const item of raw.findings) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      const claim = typeof row.claim === 'string' ? row.claim.trim() : '';
      if (!claim) continue;
      const severity = row.severity === 'high' || row.severity === 'medium' ? row.severity : 'low';
      const factRef = typeof row.factRef === 'string' ? row.factRef.trim() : '';
      findings.push({ severity, claim, factRef });
    }
  }
  if (status === 'underestimated' && findings.length === 0) {
    findings.push({ severity: 'medium', claim: '复核认为影响面可能被低估，但未给出具体条目', factRef: 'n/a' });
  }
  return { status, findings };
}

export class ReviewService {
  private readonly adapter: OpenAICompatibleAdapter;

  constructor(
    private readonly db: Db,
    opts: { timeoutMs?: number; adapter?: OpenAICompatibleAdapter } = {},
  ) {
    this.adapter =
      opts.adapter ??
      new OpenAICompatibleAdapter({
        timeoutMs: opts.timeoutMs ?? 15_000,
        retries: 0,
      });
  }

  /** 只接受事实输入；调用方拿不到把 messages 塞进来的入口。 */
  async review(
    facts: ReviewFacts,
    ctx: ReviewContext,
    mode: ReviewMode,
    signal?: AbortSignal,
  ): Promise<ReviewResult> {
    const startedAt = Date.now();
    if (!ctx.apiKey || !ctx.baseUrl || !ctx.model) {
      const unexec: ReviewResult = {
        status: 'unexec',
        findings: [],
        usage: { promptTokens: 0, completionTokens: 0 },
        latencyMs: 0,
        provider: ctx.provider,
        model: ctx.model,
        reason: '未配置模型凭证或 baseUrl，复核未执行',
      };
      this.persist(facts, ctx, mode, unexec);
      return unexec;
    }

    let content = '';
    let finishReason = '';
    let usage = { promptTokens: 0, completionTokens: 0 };
    try {
      const caps: ProviderCapabilities = {
        nativeTools: false,
        toolChoiceValues: [],
        contextWindow: 4096,
        retainReasoningContent: false,
        requireToolStreamFlag: false,
        explicitParallelToolCalls: false,
        supportsSystemRole: true,
      };
      const result = await this.adapter.chat(
        {
          baseUrl: ctx.baseUrl,
          apiKey: ctx.apiKey,
          model: ctx.model,
          temperature: 0,
          maxTokens: 2000,
          stream: false,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            {
              role: 'user',
              content: `事实（仅此一份，不含任何推理或计划）：\n${JSON.stringify(facts, null, 2)}\n/nothink`,
            },
          ],
        },
        caps,
        signal,
      );
      content = result.content ?? '';
      finishReason = typeof result.finishReason === 'string' ? result.finishReason : '';
      usage = {
        promptTokens: result.usage?.promptTokens ?? 0,
        completionTokens: result.usage?.completionTokens ?? 0,
      };
    } catch (err) {
      // R139-C1：UPSTREAM_TIMEOUT 的 adapter 文案叫人调 UPSTREAM_TIMEOUT_MS，但复核钩子的超时是 REVIEW_TIMEOUT_MS
      // （runtime.ts 注入），原提示指错地方——按提示改 env 不会生效。超时是「等不到」不是「答错」，仍 unexec。
      const isReviewTimeout = err instanceof AppError && err.code === ErrorCode.UPSTREAM_TIMEOUT;
      const reason = signal?.aborted
        ? '复核被取消'
        : isReviewTimeout
          ? `复核超时（REVIEW_TIMEOUT_MS，推理型上游可能需要 30s+）：${err instanceof Error ? err.message.slice(0, 200) : ''}`
          : err instanceof Error
            ? `复核调用失败：${err.message.slice(0, 200)}`
            : '复核调用失败';
      const failed: ReviewResult = {
        status: 'unexec',
        findings: [],
        usage,
        latencyMs: Date.now() - startedAt,
        provider: ctx.provider,
        model: ctx.model,
        reason,
      };
      this.persist(facts, ctx, mode, failed);
      return failed;
    }

    const parsed = parseResult(content);
    // R138-C1：截断（finishReason=length）与非 JSON 分开归因。两者都是 unexec —— 不猜测、不改判通过；
    // 区别只在 reason：截断是「预算不够」，非 JSON 是「输出形态不对」，混在一起就无法从账本判断该修哪个。
    const truncated = !parsed && finishReason === 'length';
    const result: ReviewResult = {
      status: parsed?.status ?? 'unexec',
      findings: parsed?.findings ?? [],
      usage,
      latencyMs: Date.now() - startedAt,
      provider: ctx.provider,
      model: ctx.model,
      reason: parsed
        ? undefined
        : truncated
          ? `复核输出被截断（finishReason=length，completionTokens=${usage.completionTokens}），按未执行处理`
          : '复核输出不是可解析的 JSON，按未执行处理',
    };
    this.persist(facts, ctx, mode, result);
    return result;
  }

  private persist(facts: ReviewFacts, ctx: ReviewContext, mode: ReviewMode, result: ReviewResult): void {
    this.db.run(
      `INSERT INTO agent_reviews
        (run_id, session_id, call_id, mode, status, findings_json,
         prompt_tokens, completion_tokens, latency_ms, provider, model, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ctx.runId,
        ctx.sessionId,
        facts.callId,
        mode,
        result.status,
        JSON.stringify(result.findings),
        result.usage.promptTokens,
        result.usage.completionTokens,
        result.latencyMs,
        result.provider,
        result.model,
        result.reason ?? null,
        Date.now(),
      ],
    );
  }
}
