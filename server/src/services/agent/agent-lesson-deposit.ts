/**
 * agent-lesson-deposit.ts — 终局学习沉淀外提（NEW39 / 块一）。
 *
 * 这是什么：任务结束时把本轮判决折算成经验增量（r → π'）。有判据塔时判决来自
 * JudgeService，结构化且可追溯；无判据塔时退化为按工具失败计数沉积（历史行为）。
 *
 * 为何单独存在：agent-loop.service.ts 已逼近 1539 行棘轮上限，本职责（约 76 行）
 * 只依赖注入的依赖与少量回调，不持有循环状态，可等价外提，类内保留同名薄壳。
 *
 * 谁调用：AgentLoopService.maybeDepositLesson（薄壳）。可变集合 activeTraces /
 * nonMeasureSessions 以引用传入，recordSpan / runRsiBridge 以回调注入，行为不变。
 */
import type { SessionRow } from '../memory/session.repository.js';
import type { ToolCallRepository } from '../memory/tool-call.repository.js';
import type { AgentFinishReason } from '../../types/agent-events.js';
import type { Usage } from '../../types/index.js';
import type { BudgetHit } from './loop-budget.js';
import type { TraceSpanKind } from '../observability/trace.service.js';
import type { UpdateService } from './update.service.js';
import type { JudgeService } from '../judge/judge.service.js';
import type { CriterionVerdict } from '../judge/types.js';
import { budgetKindEvidence } from './budget-kind-evidence.js';
import { appendServiceAudit } from '../rsi/service-audit-log.js';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 沉淀所需的最小依赖面：只读 deps 子集，不把整个 AgentLoopDeps 搬进来。 */
export interface LessonDepositDeps {
  policy?: UpdateService;
  judge?: JudgeService;
  monotonicGate?: import('../governance/monotonic-gate.js').MonotonicApplyHook;
  toolCalls: ToolCallRepository;
}

/** 由服务实例注入的可变状态与旁路回调（引用/回调，不复制）。 */
export interface LessonDepositCallbacks {
  activeTraces: Map<string, string>;
  nonMeasureSessions: Set<string>;
  recordSpan: (
    traceId: string | null | undefined,
    span: { kind: TraceSpanKind; name: string; status?: 'ok' | 'error'; detail?: string; durationMs?: number },
  ) => void;
  runRsiBridge: (
    sessionId: string,
    run: { verdicts: CriterionVerdict[]; runId?: number },
    traceId: string | null,
  ) => void;
}

export interface LessonDepositInput {
  deps: LessonDepositDeps;
  callbacks: LessonDepositCallbacks;
  session: SessionRow;
  finishReason: AgentFinishReason;
  iteration: number;
  usage: Usage;
  tokenBudget: number;
  budgetHit?: BudgetHit;
  runStartedAt?: number;
}

/** 知识库文件位置：优先 KB_FILE，缺省回落到 server/data/knowledge-base.json（与 codelens-knowledge-mcp 同口径）。 */
const KB_FILE = process.env.KB_FILE
  ? path.resolve(process.env.KB_FILE)
  : fileURLToPath(new URL('../../../data/knowledge-base.json', import.meta.url));

/** 知识库条目（与 MCP kb_search / kb_list 的消费形状一致）。 */
interface KnowledgeBaseItem {
  id: string;
  title: string;
  tags: string[];
  body: string;
  createdAt: number;
}

/**
 * 知识库正文组装：把会话摘要（session.summary 的 JSON.text）与本轮经验拼成条目正文。
 * - summaryJson 解析失败 / text 非字符串 → 当作无摘要，不抛错（与 summaryWatermark 降级口径一致）；
 * - 无摘要时逐字符回落 `lessons.join('；')`（零回归，与历史 writer 一致）；
 * - 有摘要时固定「摘要：…｜经验：…」顺序，摘要在前；
 * - 结果一律 slice(0, maxLen) 截断；摘要与经验皆空 → 返回 ''（不产生空条目）。
 */
export function buildKnowledgeBody(summaryJson: string | null, lessons: string[], maxLen = 400): string {
  let summaryText = '';
  if (summaryJson) {
    try {
      const parsed = JSON.parse(summaryJson) as { text?: unknown };
      if (typeof parsed.text === 'string') summaryText = parsed.text;
    } catch {
      summaryText = ''; // 坏 JSON：当无摘要，不抛错。
    }
  }
  const taught = lessons.join('；');
  const body = summaryText ? `摘要：${summaryText}｜经验：${taught}` : taught;
  return body.slice(0, maxLen);
}

/**
 * 知识库 writer（刀1 / P0-3）：把 Judge 验证过的经验文案追加进知识库文件。
 * - 只写安全内容（title + 正文片段，不含密钥/工具结果）；
 * - 文件缺失先以 `{"items":[]}` 种子创建；
 * - 任何失败只旁路告警，不阻断主链路（与沉淀/判决同口径）。
 */
function appendKnowledgeBaseItem(
  entry: { title: string; body: string; tags?: string[] },
  actor: string,
): void {
  try {
    if (!existsSync(KB_FILE)) {
      mkdirSync(path.dirname(KB_FILE), { recursive: true });
      writeFileSync(KB_FILE, JSON.stringify({ items: [] }, null, 2));
    }
    let parsed: { items?: unknown[] };
    try {
      parsed = JSON.parse(readFileSync(KB_FILE, 'utf8')) as { items?: unknown[] };
    } catch {
      parsed = { items: [] };
    }
    const items = (Array.isArray(parsed.items) ? parsed.items : []) as unknown as KnowledgeBaseItem[];
    const title = String(entry.title ?? '').trim().slice(0, 200) || '未命名会话';
    const body = String(entry.body ?? '').trim().slice(0, 400);
    if (!body) return; // 无可写正文：不产生空条目
    const itemId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    items.push({
      id: itemId,
      title,
      tags: Array.isArray(entry.tags) ? entry.tags.map(String).slice(0, 8) : [],
      body,
      createdAt: Date.now(),
    });
    writeFileSync(KB_FILE, JSON.stringify({ items }, null, 2));
    // R12-4 G1：知识库自沉积落盘后追加审计行（条目数 / KB_FILE 相对路径 / 条目 id）。
    appendServiceAudit('lesson-deposit', { itemCount: 1, kbFile: path.relative(process.cwd(), KB_FILE), itemId }, actor);
  } catch (err) {
    console.warn('[knowledge-base] 追加失败:', err instanceof Error ? err.message : String(err));
  }
}

/** 终局沉淀：任何异常只在旁路告警，不阻断收尾。 */
export function maybeDepositLesson(input: LessonDepositInput): void {
  const { deps, callbacks, session, finishReason, iteration, usage, tokenBudget, budgetHit, runStartedAt } = input;

  if (!deps.policy) return;

  if (deps.judge) {
    const judge = deps.judge;
    const policy = deps.policy;
    const traceId = callbacks.activeTraces.get(session.id);
    try {
      const run = judge.judge(session.id, {
        finishReason,
        iteration,
        tokenBudget,
        ...(budgetHit ? budgetKindEvidence(budgetHit) : {}),
        usage,
        // 熔断是本系统唯一以 circuit_open 收尾的路径；其它终止原因下
        // 即使中途开过路，对最终判决也没有额外信息量。
        circuitOpened: finishReason === 'circuit_open',
        runStartedAt,
      });
      // 判决 span：判决是「这次任务到底算不算数」的答案，必须落在轨迹上。
      callbacks.recordSpan(traceId, {
        kind: 'judge',
        name: `判决 #${run.runId ?? 0}`,
        status: run.verdict === 'fail' ? 'error' : 'ok',
        detail: `verdict=${run.verdict} score=${run.score}`,
      });
      // 知识库 writer（刀1 / P0-3）：把 Judge 验证过的经验文案落盘为可召回条目（只写 title+正文片段，无密钥）。
      const taught = policy.lessonsFor(run);
      if (taught.length > 0) {
        appendKnowledgeBaseItem(
          { title: session.title, body: buildKnowledgeBody(session.summary ?? null, taught), tags: [session.project] },
          `session:${session.id}`,
        );
      }
      const nextPolicy = deps.monotonicGate
        ? (deps.monotonicGate(policy, run, run.runId ?? 0) as import('../../repositories/policy.repository.js').Policy | null)
        : policy.applyFromJudge(run, run.runId ?? 0); // A-121 单调门（可选，未注入则原样）
      // 更新 span：只有真的改写了 π 才算一次 update（applyFromJudge 返回 null 表示没改）。
      if (nextPolicy) {
        callbacks.recordSpan(traceId, {
          kind: 'update',
          name: `策略更新（判决 #${run.runId ?? 0}）`,
          status: 'ok',
          detail: `更新后经验共 ${nextPolicy.lessons.length} 条`,
        });
      }
      // ── RSI 旁路对账（L1 机械桥）─────────────────────────────────────────
      // 双轨并存：不阻断现有闭环，只在 Update 跑完之后再补一次跨代对比。
      // RSI bridge 自己 catch 所有异常返回 error/skipped；这里再套一层 try，
      // 确保 bridge 故障不会把 Judge/Update 这步也拖下水。
      // 干活轮（rsiMeasure=false）只学习、不测量：跳过跨代对账，
      // 让固定探针轮成为唯一的代际读数来源（避免开发噪声进 RSI）。
      if (!callbacks.nonMeasureSessions.has(session.id)) {
        void callbacks.runRsiBridge(session.id, run, traceId ?? null);
      }
    } catch (err) {
      // 判决与更新是旁路能力：它失败不应连累任务收尾与用户可见结果。
      // 但绝不静默 —— 留下可诊断的告警，且自证面板的 totalRuns 能看出它没在跑。
      console.warn('[judge] 判决/更新失败，本次不产生 π 增量:', err instanceof Error ? err.message : err);
    }
    return;
  }

  // ── 回退路径：未接入判据塔时的历史行为 ────────────────────────────────
  const corrective = deps.toolCalls
    .listBySession(session.id)
    .filter((t) => t.status === 'failed' || t.status === 'rejected' || t.status === 'timeout');
  if (corrective.length === 0) return;
  const names = [...new Set(corrective.map((t) => t.display_name))].slice(0, 5).join('、');
  deps.policy.applyUpdate(
    {
      addLessons: [
        `过往任务中以下工具执行未成功（${names}），再次使用前请先核对参数、沙箱路径与安全策略，避免重复失败。`,
      ],
    },
    `tool_outcome:${corrective.length}:${finishReason}`,
  );
}