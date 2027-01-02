/**
 * RSI bridge service — 双轨并存的"旁路对账件"。
 * 职责：取回上一轮判决重建 prev Manifest；用 manifest-builder 把当前 verdicts 转成
 * next Manifest；spawn krsi CLI 拿四态 verdict；写入 policy_rsi_runs 表。
 * 设计：失败不阻断主流程（catch + warn，同 JudgeService.judgeDeep）；首次无 prev → skip；
 * 每 session 独立落账本。退出码（krsi main.go）：0 improved / 1 not_improved /
 * 2 refused / 3 undecidable；其它 → bridge 自身故障；二进制不存在 → skipped。
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { writeFile, mkdir, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import { buildManifest, hasScoredObjective, type RsiManifest, type RsiArtifact } from './manifest-builder.js';
import { releaseCriteria, prevEffectiveThresholds } from './controlled-release.js';
import type { CriterionVerdict } from '../judge/types.js';
import { reconstructedMeta, auditReasons } from './rsi-reconstruction.js';
import { appendServiceAudit } from './service-audit-log.js';
import {
  DEFAULT_KRSI_PATH,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_PRODUCER,
  type RsiBridgeDeps,
  type RsiBridgeResult,
} from './rsi-bridge.types.js';
import { parseExitCode, extractReasons, safe, averageVerdicts, extractMetrics } from './rsi-bridge-parse.js';
import { appendAnchorRecord } from './rsi-bridge-anchor.js';
import {
  buildEvidenceBody,
  evidenceDigest,
  evidenceArtifact,
  withDeepVerdict,
  applySuiteFloor,
  readEvidenceArtifact as loadEvidenceArtifact,
} from './rsi-bridge-evidence.js';
import { groupRecentVerdicts, toStoredVerdict, type RecentVerdictRow } from './rsi-bridge-rows.js';

export type { RsiVerdictState, RsiBridgeResult, RsiBridgeDeps } from './rsi-bridge.types.js';
export { averageVerdicts, extractMetrics } from './rsi-bridge-parse.js';

/** policy_rsi_runs 表的最小 DB 表面（跟 schema.ts MigrationDb 同口径）。 */
interface RsiDb {
  exec(sql: string): void;
  run(sql: string, params?: unknown): unknown;
  get<T = unknown>(sql: string, params?: unknown): T | undefined;
  all<T = unknown>(sql: string, params?: unknown): T[];
}

export class RsiBridgeService {
  private readonly krsiPath: string;
  private readonly dbDir: string;
  private readonly producer: string;
  private readonly timeoutMs: number;
  private readonly rsiDir: string;
  /** FIX: H-4 — per-session 串行闸，防止同会话连续测量轮 generation 竞态。 */
  private readonly sessionLocks = new Map<string, Promise<unknown>>();

  constructor(private readonly deps: RsiBridgeDeps) {
    this.krsiPath = deps.krsiPath ?? DEFAULT_KRSI_PATH;
    this.dbDir = deps.dbDir;
    this.producer = deps.producer ?? DEFAULT_PRODUCER;
    this.timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.rsiDir = path.join(this.dbDir, 'rsi');
  }

  /** FIX: H-4 — per-session 串行化，确保同会话的 compare 不会并发。 */
  private async withSessionLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.sessionLocks.get(sessionId) ?? Promise.resolve();
    const next = prev.then(fn);
    this.sessionLocks.set(sessionId, next);
    void next.finally(() => { // H-4: catch 派生 Promise，防 next reject 时 unhandledRejection
      if (this.sessionLocks.get(sessionId) === next) this.sessionLocks.delete(sessionId);
    }).catch(() => {}); // 真实失败仍由 return next 交给调用方，勿在此吞
    return next;
  }

  /** C3：查某次 judge run 的跨代四态判决（供单调门两阶段对账）。无记录返回 null。 */
  verdictForRun(judgeRunId: number): 'improved' | 'not_improved' | 'undecidable' | 'refused' | null {
    const row = this.deps.db.get<{ verdict: string }>(
      `SELECT verdict FROM policy_rsi_runs WHERE judge_run_id = ? ORDER BY created_at DESC LIMIT 1`,
      [judgeRunId],
    );
    return (row?.verdict as 'improved' | 'not_improved' | 'undecidable' | 'refused' | null) ?? null;
  }

  /**
   * 主入口：对当前 run 做跨代对比。
   *
   * generation 由 **session 内已有的 policy_rsi_runs 数量 + 1** 自动决定，
   * 彻底隔离 seed session 和真实 session —— 每个 session 的 RSI 代序独立计数。
   * 不需要外部（PolicyRepository）传 generation，消除 session 间串扰。
   */
  async compare(
    sessionId: string,
    _generationHint: number,
    runVerdicts: CriterionVerdict[],
    judgeRunId: number,
    /** 采样次数（默认 1）。>1 时把最近 N-1 次判决一并取均值，压制单次作答的随机波动。 */
    samples = 1,
    /** 影子判决 traceId，用于审计表关联。 */
    traceId: string | null = null,
  ): Promise<RsiBridgeResult> {
    // FIX: H-4 — per-session 串行闸，防止同会话连续测量轮 generation 竞态
    return this.withSessionLock(sessionId, () => this._compare(sessionId, _generationHint, runVerdicts, judgeRunId, samples, traceId));
  }

  async _compare(
    sessionId: string,
    _generationHint: number,
    runVerdicts: CriterionVerdict[],
    judgeRunId: number,
    samples: number,
    traceId: string | null,
  ): Promise<RsiBridgeResult> {
    // ── 多样本均值：同一探针跑 N 次，读数取均值 ────────────────────────────
    // 单次作答的 goal_term_coverage 波动可达 ±0.03，直接把两次单样本相减
    // 等于拿掷骰子的结果判"进步"。N 次取均值把标准差压到 1/√N，
    // 才让 R5 的"严格变好"对应真实差异而不是噪声。
    const effectiveVerdicts =
      samples > 1
        ? averageVerdicts([
            ...this.fetchRecentVerdicts(sessionId, judgeRunId, samples - 1),
            runVerdicts,
          ])
        : runVerdicts;

    // ── 无效测量不落代 ────────────────────────────────────────────────────────
    // 探针没产出**任何**目标读数（空回答 / 全部未执行）时，落代只会堆满
    // undecidable，generation 被推高却没有任何可比读数。
    // 注意：不能只认语义判据 —— 代码修复族的目标是 task.test_pass_rate，
    // 该判据有分就说明这一代确实量到了东西（见 hasScoredObjective）。
    const hasObjectiveScore = hasScoredObjective(effectiveVerdicts);
    if (!hasObjectiveScore) {
      return {
        state: 'skipped', exitCode: null, reportRaw: '', ledgerPath: '',
        reasons: ['探针未产生可测的目标读数（空回答或未执行），本代不计'],
      };
    }
    // ── 自动决定 session-scoped generation ────────────────────────────────────
    const prevGenRow = this.deps.db.get<{ generation: number; next_manifest_json: string | null }>(
      `SELECT generation, next_manifest_json FROM policy_rsi_runs
        WHERE session_id = ? ORDER BY generation DESC LIMIT 1`,
      [sessionId],
    );
    const prevGeneration = prevGenRow?.generation ?? 0;
    const generation = prevGeneration + 1;

    const ledgerPath = path.join(this.rsiDir, `${safe(sessionId)}.jsonl`);
    const reportPath = path.join(this.rsiDir, `${safe(sessionId)}-gen${generation}.txt`);
    const prevPath = path.join(this.rsiDir, `${safe(sessionId)}-prev-gen${prevGeneration}.json`);
    const nextPath = path.join(this.rsiDir, `${safe(sessionId)}-next-gen${generation}.json`);

    try {
      await mkdir(this.rsiDir, { recursive: true });

      // ── 把 L2 深判子行也喂进来（如果有） ────────────────────────────────────
      // 深判是 post-hoc 触发的，它在 judge_runs 里是 parent_run=本轮 runId 的子行。
      // 查一下，有深判行就把它作为一个额外的 semantic.completion verdict 拼进 manifest
      // （FIX(H)：必须基于 effectiveVerdicts 多样本均值；子行拼装见 rsi-bridge-evidence.ts）。
      const deepRow = this.deps.db.get<{ verdict: string; score: number }>(
        `SELECT verdict, score FROM judge_runs WHERE parent_run = ? LIMIT 1`,
        [judgeRunId],
      );
      let enrichedVerdicts: CriterionVerdict[] = withDeepVerdict(effectiveVerdicts, deepRow);

      // ── 0.5 套件级地板（护栏）：堵住「修 A 打坏 B，整机率仍上涨」的假绿 ──────
      // task.test_pass_rate 是整机聚合率，两个套件可以互相抵消；基线取上一代证据文件里的
      // 套件明细（manifest 只搬标量）；读不到基线记 absent。子行拼装见 rsi-bridge-evidence.ts。
      enrichedVerdicts = await applySuiteFloor(enrichedVerdicts, {
        rsiDir: this.rsiDir,
        sessionId,
        prevGeneration,
      });

      // ── 0. 钉住本轮判决的证据原像 ─────────────────────────────────────────────
      // krsi 的 R4「可锚」判据要的是「这个 manifest 指着一个真实存在、内容哈希对得上的证据文件」。
      // 每代把判决证据（judgeRunId + 全部 verdicts + 采集时间）落盘，用真 sha256 + 真字节数作为 artifacts。
      // 证据文件永久保留（不随临时 manifest 一起删），下一代/审计都能回查。
      const evidencePath = path.join(this.rsiDir, `${safe(sessionId)}-gen${generation}-evidence.json`);
      const evidenceBody = buildEvidenceBody({ sessionId, generation, judgeRunId, verdicts: enrichedVerdicts });
      await writeFile(evidencePath, evidenceBody);
      const evidenceDigestValue = evidenceDigest(evidenceBody);

      // ── 1. 构建 next Manifest ────────────────────────────────────────────────
      // 开关 OFF 时 releaseCriteria() 返回 {}，展开后等价官方调用（不传字段）。
      const nextManifest = buildManifest({
        producer: this.producer,
        generation,
        verdicts: enrichedVerdicts,
        ...releaseCriteria(this.deps.db, prevEffectiveThresholds(prevGenRow)),
        artifacts: [evidenceArtifact(evidencePath, evidenceDigestValue)],
      });
      await writeFile(nextPath, JSON.stringify(nextManifest, null, 2));

      // ── 2. 取 prev：优先复用上一代**落库的 manifest 原文** ───────────────────
      // 为什么必须复用原文、不能从 judge_verdicts 重建：
      //   krsi 的 R6 会比对「链上已记录的某一代 manifest」，重建只要有一个字节不同
      //   （字段顺序、L2 深判行是否已落库、证据产物的哈希……）就会被判
      //   「同一代存在两份不同 manifest」而整代拒收。
      // 重建只作为旧数据的兜底（列还没写过的历史行）。
      const prevManifest = prevGeneration > 0
        ? await this.loadPrevManifest(
            sessionId,
            prevGeneration,
            prevGenRow?.next_manifest_json ?? null,
            judgeRunId,
          )
        : null;
      if (!prevManifest) {
        const skipped: RsiBridgeResult = {
          state: 'skipped', exitCode: null, reportRaw: '', ledgerPath,
          reasons: ['首次运行：无可对比的上一代 manifest'],
        };
        // 首次运行也要把本代 manifest 落库：否则下一代取 prev 时读到 NULL，
        // 会退回「从 judge_runs 重建」，而重建取到的是**当前轮**的判决，
        // 于是 prev 与 next 读数永远相同（R5 恒判没变好）。这是整条链的起点，
        // 第一代不存 = 第二代必错。
        await this.recordRun(judgeRunId, sessionId, generation, skipped, null, nextManifest, traceId);
        return skipped;
      }
      // 缩进必须与 nextPath 完全一致：prev 复用的是上一代落库原文，
      // 若这一侧用紧凑 JSON 写盘、那一侧用 2 空格缩进，同一个对象会得到不同字节，
      // R6 的「同一代 manifest 必须逐字节一致」就会误报。统一 2 空格。
      await writeFile(prevPath, JSON.stringify(prevManifest, null, 2)); appendServiceAudit('rsi-bridge-evidence', { sessionId, generation, evidenceSha256: evidenceDigestValue.sha256, evidenceBytes: evidenceDigestValue.bytes, evidenceRel: path.relative(process.cwd(), evidencePath), manifestRel: path.relative(process.cwd(), nextPath) }, this.producer);
      // ── 3. spawn krsi ────────────────────────────────────────────────────────
      const result = await this.spawnKrsi(prevPath, nextPath, reportPath, ledgerPath);
      await this.recordRun(judgeRunId, sessionId, generation, result, prevManifest, nextManifest, traceId);

      // ── 4. Anchor 落链 ───────────────────────────────────────────────────────
      // 给**独立的**锚链文件追加一条带 manifest sha256 的 Anchor 行。
      //
      // 绝不能写进 krsi 自己的 ledger：那张账本是 krsi 的私有格式
      // （seq/actor/payload_b64/prev_hash 链），混入外来行后它的 R6 账本校验
      // 无法解析，从下一代起会直接 precheck 拒收（exit 2、连报告都不写）。
      // 实测症状：g1→g2 正常，g3 起全部 refused。
      await this.appendAnchor(this.anchorPath(sessionId), generation, nextManifest, prevManifest, result);

      // 清理临时 manifest（账本 JSONL 保留）
      await Promise.allSettled([rm(prevPath, { force: true }), rm(nextPath, { force: true })]);
      return result;
    } catch (err) {
      const failed: RsiBridgeResult = {
        state: 'error', exitCode: null, reportRaw: '', ledgerPath,
        reasons: [err instanceof Error ? err.message : String(err)],
      };
      // 即使是异常也记一笔 —— 否则"桥挂了"这件事在审计面上完全隐形
      try { this.recordRun(judgeRunId, sessionId, generation, failed, null, null, traceId); } catch { /* ignore */ }
      return failed;
    }
  }

  // ── 内部 ──────────────────────────────────────────────────────────────────

  /**
   * 取当前判决之前的最近 N 次判决（按 run 分组，最新的在前）。
   *
   * 只用于多样本均值：调用方保证这 N 次运行是**同一探针**的连续采样。
   * 用 judge_verdicts 还原而不依赖 judge_runs.context_json —— 后者是压缩快照，
   * 解析它等于把测量逻辑绑在一个会变的序列化格式上。
   */
  private fetchRecentVerdicts(
    sessionId: string,
    beforeRunId: number,
    limit: number,
  ): CriterionVerdict[][] {
    if (limit <= 0) return [];
    const rows = this.deps.db.all<RecentVerdictRow>(
      `SELECT run_id, layer, criterion, status, score, detail
         FROM judge_verdicts
        WHERE session_id = ? AND run_id < ?
        ORDER BY run_id DESC, id ASC`,
      [sessionId, beforeRunId],
    );
    return groupRecentVerdicts(rows, limit);
  }

  /**
   * 取上一代 Manifest：落库原文优先，缺失时才从判决重建。
   *
   * 复用原文是 R6 能连续通过的前提（见 compare() 里的说明）。
   */
  private async loadPrevManifest(
    sessionId: string,
    prevGeneration: number,
    storedJson: string | null,
    judgeRunId: number,
  ): Promise<RsiManifest | null> {
    if (storedJson) {
      try {
        return JSON.parse(storedJson) as RsiManifest;
      } catch {
        // 原文损坏 → 退回重建，至少不阻断
      }
    }
    return this.fetchPrevManifest(sessionId, prevGeneration, judgeRunId);
  }

  /**
   * 从上一次 Agent 判决重建 prev Manifest。
   *
   * 实现：查 judge_runs 找 session **当前 run 之前**的最近一次判决，
   * 读其 verdicts，重建 buildManifest。
   *
   * 必须显式排除当前 run（id < currentRunId）：当前判决此时已经落库，
   * 只按 created_at DESC 取第一条会取到自己，prev 与 next 读数就永远相同。
   *
   * 返回 null 表示"没有上一代"（首次运行 / session 没有历史判决）。
   */
  private async fetchPrevManifest(
    sessionId: string,
    prevGeneration: number,
    excludeRunId: number,
  ): Promise<RsiManifest | null> {
    const prevRun = this.deps.db
      .get<{ id: number; context_json: string | null }>(
        `SELECT id, context_json FROM judge_runs
         WHERE session_id = ? AND verdict IS NOT NULL AND id < ?
         ORDER BY id DESC LIMIT 1`,
        [sessionId, excludeRunId],
      );
    if (!prevRun) return null;

    const rows = this.deps.db.all<{
      layer: string;
      criterion: string;
      status: string;
      score: number | null;
      detail: string | null;
    }>(
      `SELECT layer, criterion, status, score, detail
         FROM judge_verdicts
        WHERE run_id = ? AND session_id = ?`,
      [prevRun.id, sessionId],
    );
    if (rows.length === 0) return null;

    const verdicts: CriterionVerdict[] = rows.map(toStoredVerdict);

    // 上一代的证据原像若还在盘上，就用真实文件重算哈希/字节数；
    // 这样 prev 与 next 两侧的 artifacts 口径一致，都是"可回查的真文件"，
    // 而不是一边真一边占位。
    const artifacts = await this.readEvidenceArtifact(sessionId, Math.max(1, prevGeneration));

    return buildManifest({
      producer: this.producer,
      generation: Math.max(1, prevGeneration),
      verdicts,
      artifacts,
      ...reconstructedMeta(prevRun.id, sessionId, prevGeneration),
    });
  }

  /** 读某代的证据原像文件（实现在 rsi-bridge-evidence.ts）。 */
  private async readEvidenceArtifact(
    sessionId: string,
    generation: number,
  ): Promise<RsiArtifact[] | undefined> {
    return loadEvidenceArtifact(this.rsiDir, sessionId, generation);
  }

  /** 锚链文件（与 krsi 的私有账本严格分离，见 compare() 里的说明）。 */
  private anchorPath(sessionId: string): string {
    return path.join(this.rsiDir, `${safe(sessionId)}-anchors.jsonl`);
  }

  /** 给锚链文件追加一条带 manifest sha256 的 Anchor 行（实现见 rsi-bridge-anchor.ts，失败不抛）。 */
  private async appendAnchor(
    ledgerPath: string,
    generation: number,
    manifest: RsiManifest,
    prevManifest: RsiManifest | null,
    result: RsiBridgeResult,
  ): Promise<void> {
    return appendAnchorRecord(ledgerPath, generation, manifest, prevManifest, result, this.producer);
  }

  /** spawn krsi，等待结果，解析报告。 */
  private async spawnKrsi(
    prevPath: string,
    nextPath: string,
    reportPath: string,
    ledgerPath: string,
  ): Promise<RsiBridgeResult> {
    // 预检：krsi 没装（沙箱重置后 /tmp/krsi 消失、或在 Windows 上跑）时，
    // spawn 只会抛一个 ENOENT，代际被记成 error —— 看起来像判据坏了，其实是仪器没装。
    // 这里明确降级为 skipped：本代读数仍写入，只是不做代际对账。
    if (!existsSync(this.krsiPath)) {
      return {
        state: 'skipped', exitCode: null, reportRaw: '', ledgerPath,
        reasons: [`krsi 未安装：${this.krsiPath}（用 KRSI_BIN_PATH 指向已编译的二进制）`],
      };
    }
    return new Promise<RsiBridgeResult>((resolve) => {
      const args = [prevPath, nextPath, reportPath, ledgerPath];
      const proc = spawn(this.krsiPath, args, {
        timeout: this.timeoutMs,
      });

      let stdout = '';
      let stderr = '';
      proc.stdout.on('data', (d) => (stdout += d.toString()));
      proc.stderr.on('data', (d) => (stderr += d.toString()));
      proc.on('error', (err) => {
        resolve({ state: 'error', exitCode: null, reasons: [`krsi spawn error: ${err.message}`],
          reportRaw: stdout + (stderr ? `\n--- stderr ---\n${stderr}` : ''), ledgerPath });
      });
      proc.on('close', (code) => {
        // 尝试读报告文件（krsi 写到磁盘比 stdout 更完整）
        this.readReportFile(reportPath)
          .then((reportRaw) => {
            const report = reportRaw || stdout;
            resolve({
              state: parseExitCode(code),
              exitCode: code,
              reasons: extractReasons(report),
              metrics: extractMetrics(report),
              reportRaw: report || stdout + stderr,
              ledgerPath,
            });
          })
          .catch(() => {
            resolve({
              state: parseExitCode(code),
              exitCode: code,
              reasons: extractReasons(stdout),
              metrics: extractMetrics(stdout),
              reportRaw: stdout + (stderr ? `\n--- stderr ---\n${stderr}` : ''),
              ledgerPath,
            });
          });
      });
    });
  }

  private async readReportFile(p: string): Promise<string> {
    const { readFile } = await import('node:fs/promises');
    return readFile(p, 'utf8');
  }

  /** 把 bridge 结果落审计表。失败不抛——外层 catch 住。 */
  private recordRun(
    judgeRunId: number,
    sessionId: string,
    generation: number,
    result: RsiBridgeResult,
    prevManifest: RsiManifest | null,
    nextManifest: RsiManifest | null,
    traceId: string | null,
  ): void {
    const metrics = result.metrics ? JSON.stringify(result.metrics) : null;
    const storedReasons = auditReasons(result.reasons, prevManifest);
    this.deps.db.run(
      `INSERT INTO policy_rsi_runs
         (judge_run_id, session_id, generation, prev_generation,
          verdict, exit_code, reasons_json, metrics_json,
          prev_readings_json, next_readings_json, next_manifest_json,
          ledger_path, trace_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        judgeRunId,
        sessionId,
        generation,
        prevManifest?.generation ?? null,
        result.state,
        result.exitCode,
        JSON.stringify(storedReasons),
        metrics,
        prevManifest ? JSON.stringify(prevManifest.readings) : null,
        nextManifest ? JSON.stringify(nextManifest.readings) : null,
        // 原文落库：下一代直接复用，保证与链上记录逐字节一致
        nextManifest ? JSON.stringify(nextManifest) : null,
        result.ledgerPath,
        traceId,
        Date.now(),
      ],
    );
  }
}
