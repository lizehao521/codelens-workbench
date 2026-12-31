/**
 * RunState：一次 run 的结构化状态 + 模板化结论。
 *
 * 设计约束：
 * - 只在服务端落「结构化事实」：阶段、工具、审批、文件改动引用、错误/降级、成本。
 * - **不落**工具参数正文、模型输出正文、密钥；工具只保留名称、callId、摘要。
 * - 汇报卡里的每个数字都从 RunState 读，不在收尾时另起一套统计。
 */

import type { Db } from '../../repositories/db.js';
import { budgetUnfinished } from './run-budget-copy.js'; import { sanitizeBudgetRecord } from './run-budget-caliber.js';
import { buildRunReport } from './run-state-report.js';
import { sanitizeCost } from './run-cost-caliber.js'; import { finiteTokenCount } from '../../providers/usage-number.js';
import type {
  RunApprovalRecord,
  RunBudgetAdjustmentRecord,
  RunBudgetRecord,
  RunCostRecord,
  RunCutoffRecord,
  RunDegradedSlotRecord,
  RunErrorRecord,
  RunFileChangeRecord,
  RunPlaybookRecord, RunRecallRecord, RunReport, RunStageName, RunStateData, RunThinkingDowngradeRecord, RunToolRecord, StallCause,
} from '../../types/run-state.js';

export interface RunStateStartInput {
  runId: string;
  sessionId: string;
  provider: string;
  model: string;
  channel: string | null;
}

export interface RunStateServiceOptions {
  /** true = 每轮都出汇报卡；false（默认）= 仅有实质变化时出。 */
  everyRun?: boolean;
  /** 成本触发阈值（prompt+completion）。R50-C3：已接线到 buildRunReport（非有限 / ≤0 = 关闭）。 */
  costTokenThreshold?: number;
}

const DEFAULT_STATE = (input: RunStateStartInput): RunStateData => ({
  runId: input.runId,
  sessionId: input.sessionId,
  provider: input.provider,
  model: input.model,
  channel: input.channel,
  startedAt: Date.now(),
  endedAt: null,
  status: 'running',
  finishReason: null,
  stages: [],
  tools: [],
  approvals: [],
  fileChanges: [],
  errors: [],
  cost: {
    promptTokens: 0, completionTokens: 0, reviewPromptTokens: 0, reviewCompletionTokens: 0, durationMs: 0,
    refinePromptTokens: 0, refineCompletionTokens: 0, refineCalls: 0, refineDurationMs: 0,
    reasonerPromptTokens: 0, reasonerCompletionTokens: 0, reasonerCalls: 0, reasonerDurationMs: 0,
    reasonerDegraded: false,
  },
  budget: null,
  budgetAdjustments: [],
  cutoff: null,
});

export class RunStateService {
  private readonly everyRun: boolean;
  private readonly costTokenThreshold: number;

  constructor(
    private readonly db: Db,
    opts: RunStateServiceOptions = {},
  ) {
    this.everyRun = opts.everyRun === true;
    this.costTokenThreshold = opts.costTokenThreshold ?? 8000;
  }

  /**
   * H-2 FIX: read-modify-write 的串行化入口。
   *
   * 为什么是同步执行而不是 Promise 链：读侧（get / list / getReport）是同步 API，
   * 若写操作挂在微任务队列里，`finish()` 之后立刻查询仍会读到旧的 `running` ——
   * 这条语义裂缝会被「收尾后马上取报告」的真实路径踩中（run-state.test 13 例）。
   * DB 写本身同步，单线程调用顺序已保证串行；返回 Promise 仅为兼容既有 await 调用方。
   */
  private enqueueWrite<T>(_runId: string, fn: () => T): Promise<T> {
    try {
      return Promise.resolve(fn());
    } catch (err) {
      // FIX(收尾-unhandled)：写失败在此留痕。返回 rejected Promise 的契约不变
      // （await 调用方仍需感知失败）；但 fire-and-forget 调用方若漏了 catch，
      // 至少日志有据可查，不会「汇报卡静默丢失 + unhandledRejection」双重失联。
      console.warn(`[run-state] DB 写失败 runId=${_runId}:`, err);
      return Promise.reject(err);
    }
  }

  start(input: RunStateStartInput): RunStateData {
    const state = DEFAULT_STATE(input);
    this.db.run(
      `INSERT OR REPLACE INTO agent_runs
        (run_id, session_id, status, provider, model, channel, state_json, started_at, ended_at)
       VALUES (?, ?, 'running', ?, ?, ?, ?, ?, NULL)`,
      [input.runId, input.sessionId, input.provider, input.model, input.channel, JSON.stringify(state), state.startedAt],
    );
    return state;
  }

  private read(runId: string): RunStateData | null {
    const row = this.db.get<{ state_json: string }>('SELECT state_json FROM agent_runs WHERE run_id = ?', [runId]);
    if (!row) return null;
    try {
      return JSON.parse(row.state_json) as RunStateData;
    } catch (err) {
      // FIX(H-2): 解析失败不再静默——留痕后降级 null（read-modify-write 守卫仍会阻止脏写）。
      console.warn(`[run-state] state_json 解析失败，runId=${runId}`, err);
      return null;
    }
  }

  private write(state: RunStateData, status?: RunStateData['status'], report?: RunReport): void {
    this.db.run(
      `UPDATE agent_runs SET state_json = ?, status = ?, report_json = ?, ended_at = ? WHERE run_id = ?`,
      [
        JSON.stringify(state),
        status ?? state.status,
        report ? JSON.stringify(report) : null,
        state.endedAt,
        state.runId,
      ],
    );
  }

  stage(runId: string, stage: RunStageName, detail: string | null = null): Promise<void> {
    // FIX: H-2 — 走写队列串行化
    return this.enqueueWrite(runId, () => {
      const state = this.read(runId);
      if (!state) return;
      const now = Date.now();
      state.stages.push({ stage, at: now, elapsedMs: now - state.startedAt, detail });
      this.write(state);
    });
  }

  tool(runId: string, record: RunToolRecord): Promise<void> {
    // FIX: H-2 — 走写队列串行化
    return this.enqueueWrite(runId, () => {
      const state = this.read(runId);
      if (!state) return;
      state.tools.push(record);
      this.write(state);
    });
  }

  approval(runId: string, record: RunApprovalRecord): Promise<void> {
    // FIX: H-2 — 走写队列串行化
    return this.enqueueWrite(runId, () => {
      const state = this.read(runId);
      if (!state) return;
      state.approvals.push(record);
      this.write(state);
    });
  }

  fileChange(runId: string, record: RunFileChangeRecord): Promise<void> {
    // FIX: H-2 — 走写队列串行化
    return this.enqueueWrite(runId, () => {
      const state = this.read(runId);
      if (!state) return;
      state.fileChanges.push(record);
      this.write(state);
    });
  }

  error(runId: string, record: RunErrorRecord): Promise<void> {
    // FIX: H-2 — 走写队列串行化
    return this.enqueueWrite(runId, () => {
      const state = this.read(runId);
      if (!state) return;
      state.errors.push(record);
      this.write(state);
    });
  }

  cost(runId: string, cost: Partial<RunCostRecord>): Promise<void> {
    // FIX: H-2 — 走写队列串行化
    return this.enqueueWrite(runId, () => {
      const state = this.read(runId);
      if (!state) return;
      state.cost = sanitizeCost({ ...state.cost, ...cost }); // R50-C2：写侧口径 = 有限非负（脏数字不得入账）
      this.write(state);
    });
  }

  addReviewCost(runId: string, promptTokens: number, completionTokens: number): Promise<void> {
    // FIX: H-2 — 走写队列串行化
    return this.enqueueWrite(runId, () => {
      const state = this.read(runId);
      if (!state) return;
      state.cost = sanitizeCost({
        ...state.cost,
        reviewPromptTokens: finiteTokenCount(state.cost.reviewPromptTokens, 0) + finiteTokenCount(promptTokens, 0),
        reviewCompletionTokens: finiteTokenCount(state.cost.reviewCompletionTokens, 0) + finiteTokenCount(completionTokens, 0),
      }); // R50-C2：复核用量入账同口径
      this.write(state);
    });
  }

  /** A：记录触顶的那一道预算（先于 finish 调用，保证 cutoff 能读到）。 */
  budget(runId: string, record: RunBudgetRecord): Promise<void> {
    // FIX: H-2 — 走写队列串行化
    return this.enqueueWrite(runId, () => {
      const state = this.read(runId);
      if (!state) return;
      state.budget = record;
      this.write(state);
    });
  }

  /** A：记录一次自适应 token 预算扩展；旧 state 缺字段时就地补空数组。 */
  budgetAdjustment(runId: string, record: RunBudgetAdjustmentRecord): Promise<void> {
    // FIX: H-2 — 走写队列串行化
    return this.enqueueWrite(runId, () => {
      const state = this.read(runId);
      if (!state) return;
      (state.budgetAdjustments ??= []).push(record);
      this.write(state);
    });
  }

  /**
   * A：记录一次槽位降级。
   *
   * 同时写两处，缺一不可：
   *  - `degradedSlots`：报告层的结构化证据（run_report.degradedSlots）；
   *  - `errors`：复用既有「错误/降级」触发器 —— 即使前端不认识 slot_degraded，
   *    RunReportCard 也会因此多一条「错误/降级」，降级不会被静默吞掉。
   */
  slotDegraded(runId: string, record: RunDegradedSlotRecord & { detail: string }): Promise<void> {
    return this.enqueueWrite(runId, () => {
      const state = this.read(runId);
      if (!state) return;
      (state.degradedSlots ??= []).push({ slot: record.slot, reason: record.reason });
      state.errors.push({
        code: `SLOT_${record.slot.toUpperCase()}_DEGRADED`,
        kind: 'degraded',
        message: record.detail,
        at: Date.now(),
      });
      this.write(state);
    });
  }

  /** 片4：记录召回注入结果（只读增强项，不进 errors，避免改变 triggers 出卡）。 */
  recallInjected(runId: string, record: RunRecallRecord): Promise<void> {
    return this.enqueueWrite(runId, () => {
      const state = this.read(runId);
      if (!state) return;
      state.recall = record;
      this.write(state);
    });
  }
  playbookInjected(runId: string, record: RunPlaybookRecord): Promise<void> { return this.enqueueWrite(runId, () => { const s = this.read(runId); if (s) { s.playbookInjected = record; this.write(s); } }); }

  /** 片6：记录思考降档，按 (runId, step) 去重（重试同一步只留首条，避免降档次数失真）。 */
  budgetDowngrade(runId: string, record: RunThinkingDowngradeRecord): Promise<void> {
    return this.enqueueWrite(runId, () => {
      const state = this.read(runId);
      if (!state) return;
      const list = (state.downgrades ??= []);
      if (!list.some((d) => d.atStep === record.atStep)) list.push(record);
      this.write(state);
    });
  }

  /**
   * 收尾：无论正常/错误/中止都走这里；返回的 report 是唯一对外结论来源。
   */
  finish(
    runId: string,
    status: RunStateData['status'],
    finishReason: string | null,
    usage: { promptTokens: number; completionTokens: number },
    /** 收尾原因的可读细节（如 context_full 的压缩自检失败项）；stallCause = T-12 受阻停止的结构化原因（仅 stalled 传入）。 */
    detail?: string | null, stallCause?: StallCause,
  ): Promise<RunReport | null> {
    // FIX: H-2 — 走写队列串行化，避免与并发写链丢失更新
    return this.enqueueWrite(runId, () => {
      const state = this.read(runId);
      if (!state) return null;
      const endedAt = Date.now();
      state.endedAt = endedAt;
      state.status = status;
      state.finishReason = finishReason; if (stallCause) state.stallCause = stallCause;
      // R50-C2 口径 + R52-C3：durationMs 也并入 sanitizeCost（旧直写把 NaN / 负值落 state_json；legacy 缺 startedAt → 0）。
      state.cost = sanitizeCost({ ...state.cost, promptTokens: usage.promptTokens, completionTokens: usage.completionTokens, durationMs: endedAt - state.startedAt });

      // A：收尾截止点 —— 从 RunState 自身事实推导，不另起统计。
      // R54-C2：finish 侧走同一净化口径（未知 kind → null，不把不可归因记录留成预算证据；cutoff.unfinished 不再丢字段）。
      const budget = sanitizeBudgetRecord(state.budget);
      state.budget = budget;
      const cutoff: RunCutoffRecord = {
        lastStage: state.stages[state.stages.length - 1]?.stage ?? null,
        completedToolCalls: state.tools.length,
        completedFileChanges: state.fileChanges.length,
        unfinished: budget ? budgetUnfinished(budget) : state.finishReason === 'max_iterations' ? ['达到最大轮次上限，后续步骤未执行'] : [],
      };
      state.cutoff = cutoff;

      const report = this.buildReport(state, detail);
      this.write(state, status, report);
      return report;
    });
  }

  /** 报告构建已抽到 run-state-report.ts；保留薄委托以兼容既有调用点。 */
  buildReport(state: RunStateData, detail?: string | null): RunReport {
    return buildRunReport(state, { everyRun: this.everyRun, detail, costTokenThreshold: this.costTokenThreshold });
  }

  get(runId: string): RunStateData | null {
    return this.read(runId);
  }

  getReport(runId: string): RunReport | null {
    const row = this.db.get<{ report_json: string | null }>('SELECT report_json FROM agent_runs WHERE run_id = ?', [runId]);
    if (!row?.report_json) return null;
    try {
      return JSON.parse(row.report_json) as RunReport;
    } catch {
      return null;
    }
  }

  list(sessionId: string, limit = 50): Array<{ runId: string; status: string; startedAt: number; summary: string | null }> {
    // R38-C1：LIMIT 只收整数（SQLite 对小数 / 非有限值抛 datatype mismatch）→ 内部再兜一层。
    const safeLimit = Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 1), 200) : 50;
    return this.db
      .all<{ run_id: string; status: string; started_at: number; report_json: string | null }>(
        `SELECT run_id, status, started_at, report_json FROM agent_runs WHERE session_id = ? ORDER BY started_at DESC LIMIT ?`,
        [sessionId, safeLimit],
      )
      .map((row) => {
        let summary: string | null = null;
        if (row.report_json) {
          try {
            summary = (JSON.parse(row.report_json) as RunReport).summary;
          } catch {
            summary = null;
          }
        }
        return { runId: row.run_id, status: row.status, startedAt: row.started_at, summary };
      });
  }
}
