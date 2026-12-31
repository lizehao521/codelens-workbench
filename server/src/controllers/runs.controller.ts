/**
 * Runs controller — 结构化 run 状态与汇报卡的查询面。
 *
 *  - GET /runs/:runId → { state, report }
 *  - GET /runs?sessionId=&limit= → { runs }
 *
 * RunState 里**不含**凭证：start() 只落 provider/model/channel 与计数，
 * 不含 key/baseUrl。API 因此无需额外脱敏，但也不返回 state_json 原文以外的
 * 任何内部字段。
 */

import type { Request, Response } from 'express';
import type { RunStateService } from '../services/agent/run-state.service.js';
import type { CheckpointService, RunEvidenceStep } from '../services/tx/checkpoint.service.js';
import type { RunResumeService } from '../services/agent/run-resume.service.js';
import type { SessionRepository } from '../services/memory/session.repository.js';
import { assertSessionOwned } from '../services/memory/session-access.js';
import { buildAuditExport } from '../services/export/audit-report.service.js';
import { sanitizeFilenamePart } from '../services/export/markdown-export.service.js';

export class RunsController {
  constructor(
    private readonly service: RunStateService,
    private readonly checkpoints: CheckpointService,
    private readonly resumeService: RunResumeService,
    private readonly sessions: SessionRepository,
  ) {}

  get(req: Request, res: Response): void {
    const runId = typeof req.params.runId === 'string' ? req.params.runId : '';
    const state = this.service.get(runId);
    if (!state) {
      res.status(404).json({ error: { code: 'RUN_NOT_FOUND', message: `run 不存在: ${runId}` } });
      return;
    }
    assertSessionOwned(this.sessions.get(state.sessionId), req);
    res.json({ state, report: this.service.getReport(runId) });
  }

  /**
   * D：审计台数据面。diff 全部来自 checkpoint 落库的 diff_json（历史快照），
   * 绝不用当前磁盘重算；每条 hunk 带 step / toolCallIds / checkpointId，
   * 供前端反向跳到审批、复核与快照版本。
   */
  /** 404 / 归属校验 / 审计台 payload 构建，audit 与 exportAudit 共用。 */
  private buildAuditPayload(req: Request, res: Response): Record<string, unknown> | null {
    const runId = typeof req.params.runId === 'string' ? req.params.runId : '';
    const state = this.service.get(runId);
    const evidence = this.checkpoints.getRun(runId);
    if (!state && evidence.steps.length === 0) {
      res.status(404).json({ error: { code: 'RUN_NOT_FOUND', message: `run 不存在: ${runId}` } });
      return null;
    }
    // 归属校验：优先用 run 自身的 session；run 已被清理时用证据链里的会话兜底。
    if (state) assertSessionOwned(this.sessions.get(state.sessionId), req);
    else for (const sessionId of evidence.sessions) assertSessionOwned(this.sessions.get(sessionId), req);

    const steps: RunEvidenceStep[] = evidence.steps;
    // 每条 hunk 反向标注来源（第几步 / 哪次调用 / 哪个快照），前端据此可跳回审批与复核。
    const attributedSteps = steps.map((s) => ({
      ...s,
      files: s.files.map((f) => ({
        ...f,
        step: s.step,
        checkpointId: s.checkpointId,
        toolCallIds: s.toolCallIds,
      })),
    }));
    const files = [...new Set(steps.flatMap((s) => s.files.map((f) => f.path)))].map((path) => {
      const history = steps
        .filter((s) => s.files.some((f) => f.path === path))
        .map((s) => ({
          step: s.step,
          checkpointId: s.checkpointId,
          status: s.status,
          restoredAt: s.restoredAt,
          toolCallIds: s.toolCallIds,
        }));
      // 以最后一次出现的 operation 为准：create 之后又 write 仍算「新增」，
      // 因为 before 始终为空，撤销语义是删掉整个 run 建出来的文件。
      const lastOp = steps
        .filter((s) => s.files.some((f) => f.path === path))
        .flatMap((s) => s.files.filter((f) => f.path === path))
        .pop()?.operation;
      return { path, operation: lastOp ?? 'write', steps: history };
    });

    return {
      runId,
      report: this.service.getReport(runId),
      budget: state?.budget ?? null,
      cost: state?.cost ?? null,
      stages: state?.stages ?? [],
      approvals: state?.approvals ?? [],
      files,
      steps: attributedSteps,
      fileCount: evidence.fileCount,
      totalBytes: evidence.totalBytes,
      undo: {
        runAvailable: steps.some((s) => s.status === 'active'),
        activeSnapshots: steps.filter((s) => s.status === 'active').length,
      },
    };
  }

  audit(req: Request, res: Response): void {
    const payload = this.buildAuditPayload(req, res);
    if (!payload) return;
    res.json(payload);
  }

  /** T-13：导出《任务审计报告》MD / JSON（5 段 + 自动脱敏 + 附件下载）。 */
  exportAudit(req: Request, res: Response): void {
    const rawFormat = req.query.format;
    let format: 'md' | 'json' = 'md';
    if (rawFormat !== undefined) {
      if (rawFormat === 'md' || rawFormat === 'json') format = rawFormat;
      else {
        res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'format 仅支持 md 或 json' } });
        return;
      }
    }
    const payload = this.buildAuditPayload(req, res);
    if (!payload) return;
    const built = buildAuditExport(
      {
        runId: String(payload.runId ?? ''),
        report: payload.report,
        budget: payload.budget,
        cost: payload.cost,
        stages: Array.isArray(payload.stages) ? payload.stages : [],
        approvals: Array.isArray(payload.approvals) ? payload.approvals : [],
        files: Array.isArray(payload.files) ? payload.files : [],
        steps: Array.isArray(payload.steps) ? payload.steps : [],
      },
      format,
    );
    const filename = built.filename;
    const asciiFallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    const rfc5987 = encodeURIComponent(filename).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    res
      .status(200)
      .setHeader('Content-Type', format === 'json' ? 'application/json; charset=utf-8' : 'text/markdown; charset=utf-8')
      .setHeader('Content-Disposition', `attachment; filename="${asciiFallback}"; filename*=UTF-8''${rfc5987}`)
      .setHeader('Cache-Control', 'no-store')
      .setHeader('X-Content-Type-Options', 'nosniff');
    if (built.degraded) res.setHeader('X-Audit-Degraded', '1');
    res.send(built.content);
  }

  /** C：按 runId 续跑；冲突时 409 + 冲突清单，且不写盘。 */
  async resume(req: Request, res: Response): Promise<void> {
    const runId = typeof req.params.runId === 'string' ? req.params.runId : '';
    const state = this.service.get(runId);
    if (state) assertSessionOwned(this.sessions.get(state.sessionId), req);
    const result = await this.resumeService.precheck(runId);
    if (result.status === 'not_found') {
      res.status(404).json({
        status: result.status,
        error: { code: 'RUN_NOT_FOUND', message: `run 不存在: ${runId}` },
      });
      return;
    }
    if (result.status === 'conflict') {
      res.status(409).json({ status: result.status, runId, conflicts: result.conflicts });
      return;
    }
    if (result.status === 'not_resumable') {
      res.status(409).json({ status: result.status, runId, reason: result.reason });
      return;
    }
    res.json(result);
  }

  list(req: Request, res: Response): void {
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : '';
    if (!sessionId) {
      res.status(400).json({ error: { code: 'SESSION_REQUIRED', message: '需要 sessionId 查询 run 列表' } });
      return;
    }
    assertSessionOwned(this.sessions.get(sessionId), req);
    const rawLimit = Number(req.query.limit);
    // R38-C1：SQLite 的 LIMIT 只收整数（小数 → datatype mismatch → 500）→ 先截断再夹取；
    // 非正 / 非有限 / 非数字回落默认 50（旧口径不变）。
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 50;
    res.json({ runs: this.service.list(sessionId, limit) });
  }
}
