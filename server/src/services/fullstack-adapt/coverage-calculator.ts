/**
 * fullstack-adapt 维度覆盖率计算：从变更清单 + 检查失败记录推导每个维度的覆盖结论。
 *
 * 与 code-review/coverage-calculator.ts 同构（同一契约语义，两个组件各持一份，
 * 不互相 import：design.md §1.1.1 扩展方向约束要求 fullstack-adapt 不反向依赖 code-review）。
 *
 * 三态口径：
 *  - 维度关闭 → '已禁用'
 *  - 检查器抛错 → 占位变更（[检查失败]），**绝不收口成「通过」**（用「没测」换绿灯是假绿）
 *  - 有变更 → 变更清单；否则 → '通过'
 */
import type { AdaptDimension } from './config.js';
import type { AdaptChange, AdaptDimensionCoverage } from './types.js';

/** 五维顺序（与 config.ts 的 AdaptDimension 一致）。 */
const DIMENSIONS: readonly AdaptDimension[] = ['目录结构', '配置一致性', '接口契约', '依赖对齐', '路由映射'];

/**
 * 构造「检查失败」占位变更。
 *
 * AdaptDimensionCoverage 只有 '通过' | '已禁用' | AdaptChange[]，无法直接写「检查失败」状态。
 * 用一条带 [检查失败] 前缀的变更承载错误信息：该维度落到非空变更清单而不是「通过」，
 * 调用方既能从 coverage 读到失败，也能从计划 errors 拿到原始异常。
 *
 * level 取最高级 '必要'：结论不可信，不能被严重级别阈值过滤掉
 * （否则低阈值又把失败吞回「通过」，同一假绿换入口复现）。
 */
function failedCheckChange(dim: AdaptDimension, reason: string): AdaptChange {
  return {
    filePath: '',
    line: 0,
    dimension: dim,
    level: '必要',
    description: `[检查失败] ${dim} 维度检查器异常：${reason}`,
    changeType: '修改',
  };
}

/**
 * 维度覆盖计算。
 *
 * failedDimensions 是可选参数（旧调用方零改动）：维度名 → 异常信息。
 * 检查器异常绝不能被 swallow 成「无变更=通过」。
 */
export function computeCoverage(
  changes: AdaptChange[],
  dimensions: Readonly<Record<AdaptDimension, boolean>>,
  failedDimensions: Readonly<Partial<Record<AdaptDimension, string>>> = {},
): AdaptDimensionCoverage {
  const c: AdaptDimensionCoverage = {
    目录结构: '通过',
    配置一致性: '通过',
    接口契约: '通过',
    依赖对齐: '通过',
    路由映射: '通过',
  };
  for (const dim of DIMENSIONS) {
    if (!dimensions[dim]) {
      c[dim] = '已禁用';
      continue;
    }
    const failure = failedDimensions[dim];
    if (failure !== undefined) {
      c[dim] = [failedCheckChange(dim, failure)];
      continue;
    }
    const dc = changes.filter((ch) => ch.dimension === dim);
    c[dim] = dc.length > 0 ? dc : '通过';
  }
  return c;
}
