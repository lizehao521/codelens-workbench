/**
 * code-review 组件审查编排服务。
 *
 * 编排文件扫描器 + 六维度检查器 + 对抗校验，聚合六维度结果，持久化审查报告。
 * - 非对抗模式：纯静态分析（确定性），六维度检查器分派 + 严重级别阈值过滤。
 * - 对抗模式：委托 AdversaryService.adversarialReview()，聚合其报告与对抗记录。
 * 被审查文件内容不变（只读，DFX §5.1.1.6）。维度开关关闭标注'已禁用'。
 */
import { randomUUID } from 'node:crypto';
import { scanFiles, type ScannedFile } from './file-scanner.js';
import type { ReviewConfig, ReviewDimension } from './config.js';
import type {
  Dispute,
  QualityIssue,
  ReviewReport,
  ReviewRequest,
  ReviewResult,
  ReviewExecutionContext,
} from './types.js';
import type { ReportRepository } from './report.repository.js';
import { checkSyntax } from './dimension-checkers/syntax.checker.js';
import { checkTypeSafety } from './dimension-checkers/type-safety.checker.js';
import { clearTypeSafetyCache } from './dimension-checkers/type-safety.checker.js';
import { checkStyle } from './dimension-checkers/style.checker.js';
import { checkSecurityPattern } from './dimension-checkers/security-pattern.checker.js';
import { checkDeadCode } from './dimension-checkers/dead-code.checker.js';
import { checkComplexity } from './dimension-checkers/complexity.checker.js';
import { computeCoverage } from './adversary.service.js';
import type { AdversaryService } from './adversary.service.js';
import { AppError } from '../../utils/errors.js';

const DIMENSIONS: readonly ReviewDimension[] = ['语法正确性', '类型安全', '代码风格', '安全模式', '死代码', '圈复杂度'];

const SEVERITY_ORDER: Record<string, number> = { '阻塞': 3, '重要': 2, '建议': 1 };

/**
 * H：报告附加 errors 诊断字段。code-review/types.ts 不在本次独占清单内，
 * 这里用交叉类型承载，不改变 ReviewReport 既有契约（旧消费方零影响）。
 */
type ReviewReportWithErrors = ReviewReport & { errors?: string[] };

/**
 * 争议维度的推断：先认「关联条目」里出现的维度名，认不出用调用方给的兜底维度。
 * 只做包含匹配、不做语法解析 —— 关联条目是对抗审查员写的自然语言，格式不可保证。
 */
function inferDisputeDimension(associatedItem: string, fallback: ReviewDimension): ReviewDimension {
  for (const dim of DIMENSIONS) {
    if (associatedItem.includes(dim)) return dim;
  }
  return fallback;
}

/** 错误摘要（从 review 的 catch 里抽出的三元：降嵌套深度 4 → 3，语义逐字不变）。 */
function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

type Checker = (f: ScannedFile, c: ReviewConfig) => Promise<QualityIssue[]>;

const CHECKERS: Record<ReviewDimension, Checker> = {
  语法正确性: checkSyntax,
  类型安全: checkTypeSafety,
  代码风格: checkStyle,
  安全模式: checkSecurityPattern,
  死代码: checkDeadCode,
  圈复杂度: checkComplexity,
};

export class ReviewService {
  constructor(
    private readonly repo: ReportRepository,
    private readonly config: ReviewConfig,
    private readonly adversary?: AdversaryService,
  ) {}

  async review(request: ReviewRequest, ctx: ReviewExecutionContext): Promise<ReviewResult> {
    ctx.reportProgress('review', '开始审查');
    if (!request.scope || request.granularity === undefined) {
      throw new AppError('VALIDATION_ERROR', 'TOOL_INVALID_ARGS: scope/granularity 必填', 400);
    }
    if (request.adversarial?.enabled === true) {
      return this.adversarialReview(request, ctx);
    }
    // R23-C1：tsc 诊断缓存按**一次审查**作用域——审查边界清空，避免同一进程内
    // 第二次审查复用上一轮诊断（修复后仍报阻塞 = 假红；新错误看不到 = 假绿）。
    clearTypeSafetyCache();
    // 非对抗：纯静态分析（确定性）
    const files = await scanFiles(request.scope, request.granularity, ctx.sandboxRoot, ctx.allowedDirs, this.config);
    // R23-C2：空审不假绿——范围内没有任何可审文件（空目录 / 全是跳过项）时，
    // 六个维度不能被标成「通过」（没审过 ≠ 审过且没问题）。对标 annotate / adversarialReview 的「无可用源码」。
    if (files.every((f) => f.skipReason)) {
      const skipped = [...new Set(files.map((f) => f.skipReason))].filter(Boolean).join(' / ') || '空目录';
      throw new AppError(
        'VALIDATION_ERROR',
        `TOOL_INVALID_ARGS: 审查范围内没有可审查的源码文件（${skipped}）`,
        400,
      );
    }
    const allIssues: QualityIssue[] = [];
    const checkErrors: string[] = [];
    const failedDimensions: Partial<Record<ReviewDimension, string>> = {};
    for (const file of files) {
      if (file.skipReason) continue;
      for (const dim of DIMENSIONS) {
        if (!request.dimensions[dim]) continue;
        try {
          allIssues.push(...await CHECKERS[dim](file, this.config));
        } catch (err) {
          // H：checker 异常必须留痕。旧实现 catch{} 静默跳过 → 无 issue →
          // computeCoverage 把该维度收口成「通过」，等于用「没测」换绿灯。
          const reason = errorMessage(err);
          const message = `${file.relativePath} · ${dim}：${reason}`;
          checkErrors.push(message);
          // 同一维度多文件失败只留首条，避免 coverage 被占位问题刷屏。
          failedDimensions[dim] = failedDimensions[dim] ?? message;
        }
      }
    }
    if (checkErrors.length > 0) {
      ctx.reportProgress('review', `${checkErrors.length} 个维度检查失败，已计入报告 errors`);
    }
    const filtered = this.filterIssues(allIssues, request.severityThreshold);
    const report: ReviewReportWithErrors = {
      reportId: randomUUID(),
      scope: request.scope,
      granularity: request.granularity,
      reviewedAt: new Date().toISOString(),
      issues: filtered,
      dimensionCoverage: computeCoverage(filtered, request.dimensions, failedDimensions),
      ...(checkErrors.length > 0 ? { errors: checkErrors } : {}),
    };
    await this.repo.saveReport(report);
    ctx.reportProgress('review', '审查完成');
    return { report };
  }

  private async adversarialReview(request: ReviewRequest, ctx: ReviewExecutionContext): Promise<ReviewResult> {
    if (!this.adversary) throw new AppError('VALIDATION_ERROR', 'LLM_UNAVAILABLE: 对抗服务未配置', 400);
    if (!request.adversarial) {
      throw new AppError('VALIDATION_ERROR', 'TOOL_INVALID_ARGS: adversarial 配置缺失', 400);
    }
    const advReq = {
      scope: request.scope,
      granularity: request.granularity,
      rounds: request.adversarial.rounds,
      disputeThreshold: request.adversarial.disputeThreshold,
    };
    const advResult = await this.adversary.adversarialReview(advReq, ctx);
    // 争议必须先「并入 issues」再「按阈值过滤」，两步顺序不能换：
    //  · 前提入：对抗提出 5 条争议、主审查员零问题时，原实现产出 issues: [] + disputes: 5，
    //    调用方按 issues 判读必然误判为「零问题」，把真实风险读成通过；
    //  · 后过滤：若先过滤再并入，等于让严重级别阈值把整批争议吞掉，同一误判换个入口复现。
    const merged = [
      ...advResult.report.issues,
      ...this.disputesToIssues(advResult.record.disputes, request.dimensions),
    ];
    const filtered = this.filterIssues(merged, request.severityThreshold);
    const report: ReviewReport = {
      ...advResult.report,
      issues: filtered,
      dimensionCoverage: computeCoverage(filtered, request.dimensions),
    };
    const reportId = await this.repo.saveReport(report);
    await this.repo.saveAdversaryRecord(advResult.record, reportId);
    return { report, adversaryRecord: advResult.record };
  }

  /**
   * 对抗争议 → QualityIssue 的桥接（只**新增**进 issues，原 `disputes`/`verdicts` 字段原样保留）。
   *
   * 争议的 Schema 没有维度字段，只有「文件 + 行 + 理由 + 关联条目」，维度按以下顺序确定：
   *   1. 关联条目文本里出现维度名（对抗审查员通常照抄被质疑的条目）；
   *   2. 否则归入首个**已启用**的维度 —— 归进已禁用维度会让
   *      「issues 里有该维度问题」与「dimensionCoverage 标已禁用」同时成立，自相矛盾；
   *   3. 全部维度都关闭时退回「安全模式」（此时报告已没有任何维度可承载问题）。
   * 多轮对抗会把同一焦点反复列出，按 文件+行+理由 去重，避免同一问题被计多次。
   */
  private disputesToIssues(
    disputes: readonly Dispute[],
    dimensions: Readonly<Record<ReviewDimension, boolean>>,
  ): QualityIssue[] {
    const fallback = DIMENSIONS.find((d) => dimensions[d]) ?? '安全模式';
    const seen = new Set<string>();
    const out: QualityIssue[] = [];
    for (const d of disputes) {
      const key = `${d.filePath}\u0000${d.line}\u0000${d.reason}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        filePath: d.filePath,
        line: Number.isFinite(d.line) ? d.line : 0,
        dimension: inferDisputeDimension(d.associatedItem ?? '', fallback),
        severity: '重要',
        description: `[对抗争议] ${d.reason}`,
        suggestion: `关联条目：${d.associatedItem || '未标注'}；裁决见 adversaryRecord.verdicts`,
        source: 'adversary',
      });
    }
    return out;
  }

  /** 严重级别阈值过滤：低于 threshold 的问题不纳入报告。 */
  private filterIssues(issues: QualityIssue[], threshold: string): QualityIssue[] {
    const min = SEVERITY_ORDER[threshold] ?? 1;
    return issues.filter((i) => (SEVERITY_ORDER[i.severity] ?? 0) >= min);
  }
}