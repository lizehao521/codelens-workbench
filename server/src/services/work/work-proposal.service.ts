/**
 * WorkProposalService —— B「自生工作提案」：机会发现 → **待批**（硬闸 1）。
 *
 * 五个扫描 job（source 枚举 = PROPOSAL_SOURCES）：
 *   ① backlog-open：读 `.self-upgrade/backlog.json` 里未收口的条目（已过环境残留过滤）；
 *   ② plan-active ：`agent_plans` 里非终态（draft / approved / running）的计划；
 *   ③ run-health  ：`agent_runs` 近 14 天失败模式聚合（status × finishReason，带数字证据）；
 *   ④ tool-health ：`tool_calls` 近 14 天失败率越线的工具；
 *   ⑤ token-trend ：`messages.tokens` 按日用量峰值（对日均的倍数）。
 * 产出的 why 一律带数字证据；title 只写「模式身份」—— 数字变了不产生新提案（见 signals 文件）。
 * 产出永远是 status=pending —— 本服务**没有任何自动执行路径**：只有 approve()（人工点）
 * 才会创建会话并触发 run，且同样受每日预算闸约束（硬闸 2）。
 *
 * 去重：同 source+title 已存在则不重复生成（service 先查，唯一索引兜底）。
 * 被 reject 的条目仍在表里挡住同 key 插入 —— 「拒绝」必须是真的不再出现。
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import type { Db } from '../../repositories/db.js';
import type {
  ProposalStatus,
  WorkProposalRepository,
  WorkProposalRow,
} from '../../repositories/work-proposal.repository.js';
import { AppError } from '../../utils/errors.js';
import { dedupCandidates } from './work-proposal.residue.js';
import { scanBacklog, scanActivePlans } from './work-proposal.legacy.js';
import { scanRunHealth, scanToolHealth, scanTokenTrend } from './work-proposal.signals.js';
import { readDailyBudget, type DailyBudget } from '../proactive/budget.service.js';
import type { ProactiveRunner, ProactiveRunResult } from '../proactive/proactive-runner.service.js';

/** 提案来源枚举（与 jobs 一一对应）。 */
export { OPEN_BACKLOG_STATUSES, scanBacklog, scanActivePlans } from './work-proposal.legacy.js';
export type { ScanBacklogOpts } from './work-proposal.legacy.js';

export const PROPOSAL_SOURCES = ['backlog-open', 'plan-active', 'run-health', 'tool-health', 'token-trend'] as const;
export type ProposalSource = (typeof PROPOSAL_SOURCES)[number];

export interface ProposalView {
  id: string;
  title: string;
  why: string | null;
  source: string;
  status: ProposalStatus;
  createdAt: number;
  decidedAt: number | null;
}

export interface ProposalCandidate {
  source: ProposalSource;
  title: string;
  why: string;
}

export interface GenerateResult {
  /** 本轮新建的提案（pending）。 */
  created: ProposalView[];
  /** 扫到但已存在（去重）的条数。 */
  duplicated: number;
  /** 各 job 扫到的候选总数（去重前）。 */
  scanned: number;
}

export interface WorkProposalServiceDeps {
  repo: WorkProposalRepository;
  db: Db;
  runner: ProactiveRunner;
  /** backlog.json 路径（测试注入）；缺省 `<repo>/.self-upgrade/backlog.json`。 */
  backlogPath?: string;
  now?: () => Date;
  env?: NodeJS.ProcessEnv;
}


/** 单次扫描每个 job 最多新建多少条：避免 49 条 backlog 一次糊满待批列表。 */
export const MAX_PER_SCAN = 10;

/** 内建 routine（可选挂载）：每日 09:00 扫描并生成提案，enabled 默认 0（不强制默认开）。 */
export const BUILTIN_SCAN_ROUTINE = {
  title: '每日工作提案扫描',
  cron: '0 9 * * *',
  prompt:
    '执行一次工作提案扫描：调用 POST /api/v1/proposals/generate 生成待批的工作提案。' +
    '来源共 5 个：backlog-open（backlog 未收口条目，已剔除一次性环境事故残留）、' +
    'plan-active（进行中的计划）、run-health（近 14 天 run 失败模式聚合）、' +
    'tool-health（近 14 天工具失败率越线）、token-trend（按日 token 用量峰值）。' +
    '然后读 GET /api/v1/proposals?status=pending，逐条看 why 里的数字，指出最值得做的 1-3 项并说明理由。' +
    '注意：不要自动执行任何提案，它们必须等人工批准。',
} as const;

export class WorkProposalService {
  private readonly repo: WorkProposalRepository;
  private readonly db: Db;
  private readonly runner: ProactiveRunner;
  private readonly backlogPath: string;
  private readonly now: () => Date;
  private readonly env: NodeJS.ProcessEnv;

  constructor(deps: WorkProposalServiceDeps) {
    this.repo = deps.repo;
    this.db = deps.db;
    this.runner = deps.runner;
    this.backlogPath = deps.backlogPath ?? defaultBacklogPath();
    this.now = deps.now ?? (() => new Date());
    this.env = deps.env ?? process.env;
  }

  list(status: ProposalStatus | null = null): ProposalView[] {
    return this.repo.list(status).map(toView);
  }

  budget(): DailyBudget {
    return readDailyBudget(this.db, this.now(), this.env);
  }

  /** 扫描两个 job，去重后写入待批提案（手动触发 / 内建 routine 调用的都是它）。 */
  generate(): GenerateResult {
    const candidates = this.scan();
    const at = this.now().getTime();
    const created: ProposalView[] = [];
    let duplicated = 0;
    let fresh = 0;
    for (const candidate of candidates) {
      if (this.repo.existsBySourceTitle(candidate.source, candidate.title)) {
        duplicated += 1;
        continue;
      }
      if (fresh >= MAX_PER_SCAN) break; // 已去重过滤后再截断：下一轮能继续推进到下一条
      const row = this.repo.insertIfAbsent({
        id: randomUUID(),
        title: candidate.title,
        why: candidate.why,
        source: candidate.source,
        createdAt: at,
      });
      if (!row) {
        duplicated += 1;
        continue;
      }
      fresh += 1;
      created.push(toView(row));
    }
    return { created, duplicated, scanned: candidates.length };
  }

  /**
   * 待批候选（纯读，无副作用）—— 五个源汇总后同批去重（同 source+title 只留一条）。
   *
   * 源与分功：
   *   ① backlog-open ：backlog 未收口条目（已过环境残留过滤，见 work-proposal.residue.ts）
   *   ② plan-active  ：agent_plans 非终态计划
   *   ③ run-health   ：近 14 天 run 失败模式聚合（status × finishReason）
   *   ④ tool-health  ：近 14 天失败率越线的工具
   *   ⑤ token-trend  ：按日 token 用量峰值
   */
  scan(): ProposalCandidate[] {
    const at = this.now().getTime();
    return dedupCandidates([
      ...scanBacklog(this.backlogPath, { now: at }),
      ...scanActivePlans(this.db),
      ...scanRunHealth(this.db, { now: at }),
      ...scanToolHealth(this.db, { now: at }),
      ...scanTokenTrend(this.db, { now: at }),
    ]);
  }

  /**
   * 批准：创建会话 + 触发 run（唯一会「动起来」的入口，且必须由人工触发）。
   * 预算超限 → 429 拒绝（硬闸 2）；非 pending → 409（状态不可重入）。
   */
  async approve(id: string): Promise<{ proposal: ProposalView; sessionId: string }> {
    const row = this.requireRow(id);
    if (row.status !== 'pending') {
      throw new AppError('VALIDATION_ERROR', `该提案已处理（status=${row.status}），不能重复批准`, 409);
    }
    const now = this.now();
    const budget = readDailyBudget(this.db, now, this.env);
    if (budget.exhausted) {
      throw new AppError(
        'BUDGET_EXCEEDED',
        `今日 token 预算已用尽（${budget.used}/${budget.limit}），提案未执行；明天自动重置或提高 ROUTINE_DAILY_TOKEN_BUDGET`,
        429,
      );
    }
    const claimed = this.repo.decide(id, 'approved', now.getTime());
    if (!claimed || claimed.status !== 'approved') {
      throw new AppError('VALIDATION_ERROR', '该提案状态已变化，不能批准', 409);
    }
    let result: ProactiveRunResult;
    try {
      result = await this.runner.start({
        title: row.title.slice(0, 200),
        prompt: proposalPrompt(row),
        source: 'proposal',
        onSettled: (settled) => {
          if (settled.started) this.repo.markDone(id, Date.now());
        },
      });
    } catch (err) {
      // 异常路径与 started=false 同构：reopen 回 pending —— 否则提案卡死在 approved（再 approve 会 409），
      // 「已批准但什么都没发生」且无法自愈。
      const reverted = this.repo.reopen(id) ?? claimed;
      const message = err instanceof Error ? err.message : String(err);
      throw new AppError('INTERNAL_ERROR', `提案执行失败：${message}`, 500, {
        proposalStatus: reverted.status,
      });
    }
    if (!result.started) {
      // 会话没建成 / run 没发出去：回到 pending，别让提案卡在「已批准但什么都没发生」。
      const reverted = this.repo.reopen(id) ?? claimed;
      throw new AppError('INTERNAL_ERROR', `提案执行失败：${result.error ?? '启动失败'}`, 500, {
        proposalStatus: reverted.status,
      });
    }
    return { proposal: toView(this.repo.get(id) ?? claimed), sessionId: result.sessionId };
  }

  /** 拒绝：不再出现（pending 列表里消失，且同 source+title 不会被下一轮扫描复活）。 */
  reject(id: string): ProposalView {
    const row = this.requireRow(id);
    if (row.status !== 'pending') {
      throw new AppError('VALIDATION_ERROR', `该提案已处理（status=${row.status}），不能重复拒绝`, 409);
    }
    const rejected = this.repo.decide(id, 'rejected', this.now().getTime());
    if (!rejected) throw new AppError('NOT_FOUND', '提案不存在或已删除', 404);
    return toView(rejected);
  }

  private requireRow(id: string): WorkProposalRow {
    const row = this.repo.get(id);
    if (!row) throw new AppError('NOT_FOUND', '提案不存在或已删除', 404);
    return row;
  }
}

/** 默认 backlog 路径：仓库根的 .self-upgrade/backlog.json（与 rsi/backlog-store 同一份账本）。 */
export function defaultBacklogPath(): string {
  // 本文件在 server/src/services/work/ → 四层 '..' 到仓库根。
  const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
  return path.join(repoRoot, '.self-upgrade', 'backlog.json');
}

/** approve 后写进会话的 user message。 */
export function proposalPrompt(row: WorkProposalRow): string {
  return [
    `工作提案已批准，请执行：${row.title}`,
    '',
    `来源：${row.source}`,
    row.why ? `理由：${row.why}` : '理由：（未记录）',
    '',
    '要求：先复述你理解的目标与范围，再动手；若发现前提不成立，先说明再决定是否继续。',
  ].join('\n');
}

function toView(row: WorkProposalRow): ProposalView {
  return {
    id: row.id,
    title: row.title,
    why: row.why,
    source: row.source,
    status: row.status,
    createdAt: row.createdAt,
    decidedAt: row.decidedAt,
  };
}
