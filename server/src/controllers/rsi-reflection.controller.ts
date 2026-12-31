/**
 * RSI Reflection Controller —— 反思报告与失败 Run 摘要（Minis 收集 Gap 来源）。
 *
 * 端点：
 *   GET /api/v1/rsi/reflection        -> 最近 N 条 RSI 反思报告（含 gaps[]）
 *   GET /api/v1/rsi/failed-runs       -> 最近 N 条失败 run 摘要（基于 judge_runs）
 *
 * 数据源：
 *   - reflection: `.self-upgrade/gaps.jsonl`（RSI 巡检产出的 gap 条目，status 默认只取 open）
 *                  ∪ ledger.jsonl 中 type: 'reflection' 条目（兼容潜在写入方；R136-C1 前曾是唯一来源，
 *                  但该 type 在 ledger 全历史 0 条、server/src 无写入者，端点因此恒为空）
 *   - failed-runs: judge_repository (judge_runs 表)
 *
 * R136-C1（轮 136 · 自己 RSI 进化自己）：把真实反思数据（gaps.jsonl，此前 server/src 零引用）
 * 接进端点——RSI 自己发现的 open gap 从此可经 HTTP 回到派单 / 账本，而不是只躺在磁盘上。
 */

import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { Db } from '../repositories/db.js';
import { JudgeRepository } from '../repositories/judge.repository.js';
import { AppError, ErrorCode } from '../utils/errors.js';

const SERVER = fileURLToPath(new URL('../..', import.meta.url));
const WORK = path.resolve(SERVER, '..', '.self-upgrade');
const LEDGER = path.join(WORK, 'ledger.jsonl');
const GAPS = path.join(WORK, 'gaps.jsonl');

const ReflectionQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(1),
  // 默认只回 open：resolved / verified 是历史，不该混进「待派单」的视野。
  status: z.enum(['open', 'verified', 'resolved']).default('open'),
});

type ReflectionQuery = z.infer<typeof ReflectionQuerySchema>;

/** 可注入数据源路径（测试用）；缺省 = 仓库内 `.self-upgrade/` 下两份 JSONL。 */
export interface RsiReflectionSources {
  gapsPath?: string;
  ledgerPath?: string;
}

type RawEntry = Record<string, unknown>;

/** 逐行 JSON.parse；坏行返回 null（调用方过滤），不让一行脏数据拖垮整个端点。 */
function readJsonl(file: string): RawEntry[] {
  if (!existsSync(file)) return [];
  try {
    return readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => {
        try {
          const parsed: unknown = JSON.parse(line);
          return parsed !== null && typeof parsed === 'object' ? (parsed as RawEntry) : null;
        } catch {
          return null;
        }
      })
      .filter((entry): entry is RawEntry => entry !== null);
  } catch {
    return [];
  }
}

export class RsiReflectionController {
  private readonly gapsPath: string;
  private readonly ledgerPath: string;

  constructor(private readonly db: Db, sources: RsiReflectionSources = {}) {
    this.gapsPath = sources.gapsPath ?? GAPS;
    this.ledgerPath = sources.ledgerPath ?? LEDGER;
  }

  // GET /api/v1/rsi/reflection - 最近 N 条 RSI 反思报告
  getReflection(req: Request, res: Response): void {
    const parse = ReflectionQuerySchema.safeParse(req.query);
    if (!parse.success) {
      res.status(400).json({ error: { code: ErrorCode.VALIDATION_ERROR, message: 'limit 必须是 1-100 的整数；status 只能是 open/verified/resolved' } });
      return;
    }
    const { limit, status } = parse.data;

    try {
      // ── 来源 1：gaps.jsonl（R136-C1 新接）──────────────────────────────────
      const fromGaps = readJsonl(this.gapsPath)
        .filter((g) => g.status === status)
        .map((g) => ({
          at: typeof g.at === 'string' ? g.at : '',
          gaps: [{
            area: g.area ?? null,
            severity: g.severity ?? null,
            status: g.status ?? null,
            finding: g.finding ?? '',
            nextAction: g.nextAction ?? null,
          }],
          priority: typeof g.severity === 'string' ? g.severity : 'medium',
          evidence: typeof g.evidence === 'string' ? [g.evidence] : [],
          raw: g,
        }));

      // ── 来源 2：ledger.jsonl 的 type:'reflection'（旧读法，保留兼容）──────
      const fromLedger = readJsonl(this.ledgerPath)
        .filter((entry) => entry.type === 'reflection')
        .map((entry) => ({
          at: entry.at,
          gaps: entry.gaps ?? [],
          priority: entry.priority ?? 'medium',
          evidence: entry.evidence ?? [],
          raw: entry,
        }));

      // 两源按时间倒序合并（最新在前；无 at 的排最后），再截 limit。
      const reflections = [...fromGaps, ...fromLedger]
        .sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))
        .slice(0, limit);

      res.json({ reflections, total: reflections.length });
    } catch (e) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: e instanceof Error ? e.message : '读取反思报告失败' } });
    }
  }

  // GET /api/v1/rsi/failed-runs - 最近 N 条失败 run 摘要（基于 judge_runs）
  getFailedRuns(req: Request, res: Response): void {
    const parse = ReflectionQuerySchema.safeParse(req.query);
    if (!parse.success) {
      res.status(400).json({ error: { code: ErrorCode.VALIDATION_ERROR, message: 'limit 必须是 1-100 的整数' } });
      return;
    }
    const { limit } = parse.data;

    try {
      const judgeRepo = new JudgeRepository(this.db);

      // 获取最近的 judge_runs（按 id 降序）
      const runs = judgeRepo.listRuns({ limit: limit * 2 });

      // 过滤失败的 runs
      const failedRuns = runs
        .filter((run: { verdict: string }) => run.verdict === 'fail' || run.verdict === 'error')
        .slice(0, limit)
        .map((run: { id: number; verdict: string; score: number; coverage: number; executed: number; total: number; created_at: number }) => ({
          runId: String(run.id),
          task: '', // judge_runs 无 task 字段
          status: run.verdict,
          createdAt: run.created_at,
          error: null,
          stage: 'judge',
          verdicts: [{
            id: String(run.id),
            kind: run.verdict,
            lesson: '',
            reason: `Judge verdict: ${run.verdict}`,
            score: run.score,
          }],
        }));

      res.json({ failedRuns, total: failedRuns.length });
    } catch (e) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: e instanceof Error ? e.message : '获取失败 run 失败' } });
    }
  }
}
