/**
 * post-sync-verify 组件验证编排服务。
 *
 * 编排流程：入参校验 → resolveInSandboxAsync 路径校验 → parseReport 解析报告
 * → 按 range 过滤（全部/已完成/未完成）→ checkDeliverables 已完成核查
 * + trackUncompleted 未完成追踪 → renderDocument 渲染文档
 * → reportRepository.saveRecord 持久化 → 返回 VerifyResult。
 *
 * 异常映射：
 *   报告不存在 → AppError('NOT_FOUND', 'REPORT_NOT_FOUND: ...')
 *   解析失败 → AppError('REPORT_PARSE_FAILED', 'REPORT_PARSE_FAILED: ...')
 *   超时 → AppError('TOOL_TIMEOUT', 'VERIFY_TIMEOUT: ...')
 *
 * 单次流程 ≤60s。
 */

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolveInSandboxAsync } from '../../tools/builtin/path-jail.js';
import { AppError, isAppError } from '../../utils/errors.js';
import type {
  VerifyRequest,
  VerifyResult,
  VerifyExecutionContext,
  VerifyRecord,
  CheckerContext,
  VerificationRecord,
  TrackingItem,
} from './types.js';
import type { VerifyConfig } from './config.js';
import type { VerifyRepository } from './report.repository.js';
import { parseReport } from './report-parser.js';
import { checkDeliverables } from './deliverable-checker.js';
import { trackUncompleted } from './tracker.js';
import { renderDocument } from './document-renderer.js';

export class VerifyService {
  constructor(
    private readonly repository: VerifyRepository,
    private readonly config: VerifyConfig,
  ) {}

  /** 默认报告路径（R6-C2：handler 缺省 reportPath 时读取，打通 config → handler 消费点）。 */
  get defaultReportPath(): string {
    return this.config.reportPath;
  }

  /**
   * R6-C13：超时检查单一出口（收敛原先 4 处复制粘贴的 signal.aborted 检查）。
   * signal 中止沿用原四条文案（逐字保持）；deadline 超支走配置预算文案（R6-C2）。
   */
  private assertNotAborted(ctx: VerifyExecutionContext, deadline: number, abortMessage: string, phase: string): void {
    if (ctx.signal.aborted) {
      throw new AppError('TOOL_TIMEOUT', abortMessage);
    }
    if (Date.now() > deadline) {
      throw new AppError('TOOL_TIMEOUT', `VERIFY_TIMEOUT: 验证超时（超过配置预算 ${this.config.timeoutMs}ms：${phase}）`);
    }
  }

  /**
   * 验证入口。编排解析 → 核查 → 追踪 → 渲染 → 持久化。
   *
   * @param request 验证请求
   * @param ctx 验证执行上下文
   * @returns 验证结果（含 document 全文 + verifyId + records）
   */
  async verify(request: VerifyRequest, ctx: VerifyExecutionContext): Promise<VerifyResult> {
    ctx.reportProgress('verify', '开始验证');

    // R6-C2：config.timeoutMs 参与 deadline 预算（此前 config 从未被读，超时只靠 signal）
    const deadline = Date.now() + this.config.timeoutMs;

    // 1. 入参校验
    if (!request.reportPath || request.reportPath.trim() === '') {
      throw new AppError('VALIDATION_ERROR', 'TOOL_INVALID_ARGS: reportPath 必填', 400);
    }
    if (!['全部', '已完成', '未完成'].includes(request.range)) {
      throw new AppError('VALIDATION_ERROR', 'TOOL_INVALID_ARGS: range 须为 全部/已完成/未完成', 400);
    }

    // 2. 超时前置检查（R6-C13：单一出口）
    this.assertNotAborted(ctx, deadline, 'VERIFY_TIMEOUT: 验证超时（信号已中止）', '入参校验后');

    // 3. 路径校验（只读 forWrite=false）
    const jail = await resolveInSandboxAsync(
      ctx.sandboxRoot,
      request.reportPath,
      false,
      undefined,
      ctx.allowedDirs ? [...ctx.allowedDirs] : undefined,
    );
    if (!jail.ok) {
      throw new AppError('NOT_FOUND', `REPORT_NOT_FOUND: 报告路径校验失败: ${jail.message}`);
    }
    const reportAbsPath = jail.absolutePath;

    // 4. 读取报告
    let content: string;
    try {
      content = readFileSync(reportAbsPath, 'utf-8');
    } catch {
      throw new AppError('NOT_FOUND', `REPORT_NOT_FOUND: 报告文件不存在: ${request.reportPath}`);
    }

    // 5. 解析报告
    ctx.reportProgress('verify', '解析报告');
    let report;
    try {
      report = parseReport(content, request.reportPath);
    } catch (err) {
      if (isAppError(err)) throw err;
      throw new AppError(
        'REPORT_PARSE_FAILED',
        `REPORT_PARSE_FAILED: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    // 6. 超时检查（R6-C13：单一出口）
    this.assertNotAborted(ctx, deadline, 'VERIFY_TIMEOUT: 验证超时（解析后信号已中止）', '解析后');

    // 7. 按 range 过滤 + 核查/追踪
    const range = request.range;
    let completedRecords: VerificationRecord[] = [];
    let trackingRecords: TrackingItem[] = [];

    const checkerCtx: CheckerContext = {
      sandboxRoot: ctx.sandboxRoot,
      allowedDirs: ctx.allowedDirs,
      signal: ctx.signal,
    };

    if (range === '全部' || range === '已完成') {
      ctx.reportProgress('verify', '核查已完成项');
      completedRecords = [...await checkDeliverables(report.completedItems, checkerCtx)];
    }

    this.assertNotAborted(ctx, deadline, 'VERIFY_TIMEOUT: 验证超时（核查后信号已中止）', '核查后');

    if (range === '全部' || range === '未完成') {
      ctx.reportProgress('verify', '追踪未完成项');
      trackingRecords = [...trackUncompleted(report.uncompletedItems, checkerCtx)];
    }

    // 8. 渲染文档
    ctx.reportProgress('verify', '渲染文档');
    const verifiedAt = new Date().toISOString();
    const document = renderDocument(verifiedAt, range, completedRecords, trackingRecords);

    // 9. 持久化
    const verifyRecord: VerifyRecord = {
      verifyId: randomUUID(),
      verifiedAt,
      range,
      completedRecords,
      trackingRecords,
    };
    await this.repository.saveRecord(verifyRecord);

    // 10. 超时检查（R6-C13：单一出口）
    this.assertNotAborted(ctx, deadline, 'VERIFY_TIMEOUT: 验证超时（持久化后信号已中止）', '持久化后');

    ctx.reportProgress('verify', `验证完成：${range}`);

    return {
      verifyId: verifyRecord.verifyId,
      verifiedAt,
      range,
      completedRecords,
      trackingRecords,
      document,
    };
  }
}