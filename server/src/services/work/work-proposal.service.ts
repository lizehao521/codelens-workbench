/**
 * WorkProposalService —— B「自生工作提案」：机会发现 → **待批**（硬闸 1）。
 *
 * 两个扫描 job（source 枚举）：
 *   ① backlog-open：读 `.self-upgrade/backlog.json` 里未收口的条目；
 *   ② plan-active ：`agent_plans` 里非终态（draft / approved / running）的计划。
 * 产出永远是 status=pending —— 本服务**没有任何自动执行路径**：只有 approve()（人工点）
 * 才会创建会话并触发 run，且同样受每日预算闸约束（硬闸 2）。
 *
 * 去重：同 source+title 已存在则不重复生成（service 先查，唯一索引兜底）。
 * 被 reject 的条目仍在表里挡住同 key 插入 —— 「拒绝」必须是真的不再出现。
 */

import { existsSync, readFileSync } from 'node:fs';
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
import { readDailyBudget, type DailyBudget } from '../proactive/budget.service.js';
import type { ProactiveRunner } from '../proactive/proactive-runner.service.js';

/** 提案来源枚举（与 jobs 一一对应）。 */
export const PROPOSAL_SOURCES = ['backlog-open', 'plan-active'] as const;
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

/**
 * backlog 里算「未收口」的状态。
 * 规格书写的是「status=open」；实际仓库数据用的是 candidate / agent_actionable / human_only / done，
 * 没有字面量 open。因此这里把 open 与「还没 done、也不是 human_only」的状态都视作待办：
 * 字面 open 兼容，真实账本能扫出东西。human_only/done 不算（前者人来做，后者已做）。
 */
export const OPEN_BACKLOG_STATUSES: readonly string[] = ['open', 'candidate', 'agent_actionable'];

/** 单次扫描每个 job 最多新建多少条：避免 49 条 backlog 一次糊满待批列表。 */
export const MAX_PER_SCAN = 10;

/** 内建 routine（可选挂载）：每日 09:00 扫描并生成提案，enabled 默认 0（不强制默认开）。 */
export const BUILTIN_SCAN_ROUTINE = {
  title: '每日工作提案扫描',
  cron: '0 9 * * *',
  prompt:
    '执行一次工作提案扫描：调用 POST /api/v1/proposals/generate 生成待批的工作提案，' +
    '然后逐条检查 backlog 与进行中的计划，指出最值得做的 1-3 项并说明理由。' +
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
   * 待批候选（纯读，无副作用）——两个 job 的扫描结果，已按来源稳定排序。
   */
  scan(): ProposalCandidate[] {
    return [...scanBacklog(this.backlogPath), ...scanActivePlans(this.db)];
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
    const result = await this.runner.start({
      title: row.title.slice(0, 200),
      prompt: proposalPrompt(row),
      source: 'proposal',
      onSettled: (settled) => {
        if (settled.started) this.repo.markDone(id, Date.now());
      },
    });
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

interface RawBacklogEntry {
  id?: string;
  status?: string;
  updatedAt?: number;
  createdAt?: number;
  defects?: Array<{ symptom?: string; severity?: string; location?: string; source?: string }>;
}

/** job ①：backlog 里未收口的条目 → 候选提案。文件缺失/损坏 → 空列表（不报错）。 */
export function scanBacklog(backlogPath: string): ProposalCandidate[] {
  if (!existsSync(backlogPath)) return [];
  let entries: RawBacklogEntry[];
  try {
    const parsed = JSON.parse(readFileSync(backlogPath, 'utf8')) as { entries?: RawBacklogEntry[] };
    entries = Array.isArray(parsed.entries) ? parsed.entries : [];
  } catch {
    return [];
  }
  const open = entries.filter((e) => typeof e.status === 'string' && OPEN_BACKLOG_STATUSES.includes(e.status));
  open.sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0) || String(a.id).localeCompare(String(b.id)));
  return open.map((entry) => {
    const defect = entry.defects?.[0];
    const symptom = (defect?.symptom ?? '待处理缺陷').replace(/\s+/g, ' ').slice(0, 80);
    const id = String(entry.id ?? 'unknown');
    const count = entry.defects?.length ?? 0;
    return {
      source: 'backlog-open' as const,
      title: `backlog：${symptom} [${id}]`.slice(0, 200),
      why:
        `backlog 条目 ${id} 状态为 ${String(entry.status)}，累计 ${count} 条缺陷记录` +
        (defect?.location ? `（首个位于 ${defect.location}）` : '') +
        '。收敛该条目可减少同类失败的重发。',
    };
  });
}

/** job ②：agent_plans 里非终态的计划 → 候选提案。 */
export function scanActivePlans(db: Db): ProposalCandidate[] {
  const rows = db.all<{ id: string; title: string; status: string; session_id: string }>(
    `SELECT id, title, status, session_id FROM agent_plans
      WHERE status IN ('draft', 'approved', 'running')
      ORDER BY updated_at DESC, id ASC`,
  );
  return rows.map((plan) => ({
    source: 'plan-active' as const,
    title: `计划：${(plan.title || '未命名计划').slice(0, 120)} [${plan.id}]`.slice(0, 200),
    why: `计划面板中的条目处于 ${plan.status}（会话 ${plan.session_id}）尚未收口，推进它可闭环该计划。`,
  }));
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
