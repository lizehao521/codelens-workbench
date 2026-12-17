/** 维度覆盖率计算：从问题清单 + 检查失败记录推导每个维度的覆盖结论。 */
import type { ReviewDimension, QualityIssue, ReviewDimensionCoverage } from './types.js';

const DIMENSIONS: readonly ReviewDimension[] = ['语法正确性', '类型安全', '代码风格', '安全模式', '死代码', '圈复杂度'];

/**
 * 构造「检查失败」占位问题。
 *
 * H：coverage 类型只有 '通过' | '已禁用' | QualityIssue[]，无法直接写「检查失败」字面状态。
 * 用一条带 [检查失败] 前缀的问题承载错误信息：该维度落到非空问题列表而不是「通过」，
 * 调用方既能从 coverage 读到失败，也能从报告 errors 拿到原始异常。
 */
function failedCheckIssue(dim: ReviewDimension, reason: string): QualityIssue {
  return {
    filePath: '',
    line: 0,
    dimension: dim,
    severity: '阻塞',
    description: `[检查失败] ${dim} 维度检查器异常：${reason}`,
    suggestion: '检查器未能执行，本维度结论不可信；请修复后重新审查，勿按「通过」采信',
    source: 'static',
  };
}

/**
 * 从问题清单计算维度覆盖：关闭→'已禁用'，检查失败→占位问题（非通过），
 * 有→问题列表，否则→'通过'。
 *
 * failedDimensions 是可选参数（旧调用方零改动）：维度名 → 异常信息。
 * H：checker 抛异常绝不能被 swallow 成「无问题=通过」。
 */
export function computeCoverage(
  issues: QualityIssue[],
  dimensions: Readonly<Record<ReviewDimension, boolean>>,
  failedDimensions: Readonly<Partial<Record<ReviewDimension, string>>> = {},
): ReviewDimensionCoverage {
  const c: ReviewDimensionCoverage = {
    语法正确性: '通过', 类型安全: '通过', 代码风格: '通过',
    安全模式: '通过', 死代码: '通过', 圈复杂度: '通过',
  };
  for (const dim of DIMENSIONS) {
    if (!dimensions[dim]) {
      c[dim] = '已禁用';
      continue;
    }
    const failure = failedDimensions[dim];
    if (failure !== undefined) {
      c[dim] = [failedCheckIssue(dim, failure)];
      continue;
    }
    const di = issues.filter((i) => i.dimension === dim);
    c[dim] = di.length > 0 ? di : '通过';
  }
  return c;
}
