/**
 * code-review 组件类型安全配置。
 *
 * ReviewConfig 消费 env 记录（process.env 或等价记录），所有字段有默认值，
 * 测试环境可被打红（C3：默认值也是判据）。
 *
 * 本文件是 ReviewDimension / Severity / ReviewConfig 的唯一定义来源；
 * code-review 服务统一经 `loadReviewConfig(process.env)` 装配（assembly.ts）。
 * 说明：env.ts 并不定义 CODE_REVIEW_* zod 字段，也不引用本文件——该配置只由本模块解析。
 */

/** 六维度审查维度。 */
export type ReviewDimension = '语法正确性' | '类型安全' | '代码风格' | '安全模式' | '死代码' | '圈复杂度';

/** 严重级别。 */
export type Severity = '阻塞' | '重要' | '建议';

/** 类型安全配置对象：全部 readonly，所有字段有默认值。 */
export interface ReviewConfig {
  readonly dimensions: Readonly<Record<ReviewDimension, boolean>>;
  readonly severityThreshold: Severity;
  readonly adversaryRounds: number;
  readonly disputeThreshold: number;
  readonly commentLanguage: string;
  readonly confirmTimeoutMs: number;
  readonly maxFileBytes: number;
}

const DEFAULT_REVIEW_DIMENSIONS: Readonly<Record<ReviewDimension, boolean>> = {
  语法正确性: true,
  类型安全: true,
  代码风格: true,
  安全模式: true,
  死代码: true,
  圈复杂度: true,
};

const SEVERITY_VALUES: readonly Severity[] = ['阻塞', '重要', '建议'];

/** 解析正整数；非法或缺失回落默认值。 */
function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * 从环境变量记录构建 ReviewConfig。所有字段有默认值。
 * 消费 env 单例字段（CODE_REVIEW_*），解析 JSON 维度开关。
 * 解析失败保留默认值，不抛错（配置容错）。
 */
export function loadReviewConfig(env: Readonly<Record<string, string | undefined>>): ReviewConfig {
  const rawDimensions = env.CODE_REVIEW_DIMENSIONS;
  let dimensions: Record<ReviewDimension, boolean> = { ...DEFAULT_REVIEW_DIMENSIONS };
  if (rawDimensions) {
    try {
      const parsed = JSON.parse(rawDimensions) as Partial<Record<ReviewDimension, boolean>>;
      (Object.keys(DEFAULT_REVIEW_DIMENSIONS) as ReviewDimension[]).forEach((key) => {
        const value = parsed[key];
        if (typeof value === 'boolean') dimensions[key] = value;
      });
    } catch {
      // JSON 解析失败保留默认值维度开关
    }
  }
  const rawSeverity = env.CODE_REVIEW_SEVERITY_THRESHOLD;
  const severityThreshold: Severity = SEVERITY_VALUES.includes(rawSeverity as Severity)
    ? (rawSeverity as Severity)
    : '建议';
  return {
    dimensions,
    severityThreshold,
    adversaryRounds: parsePositiveInt(env.CODE_REVIEW_ADVERSARY_ROUNDS, 3),
    disputeThreshold: parsePositiveInt(env.CODE_REVIEW_ADVERSARY_DISPUTE_THRESHOLD, 20),
    commentLanguage: env.CODE_REVIEW_COMMENT_LANGUAGE ?? 'zh-CN',
    confirmTimeoutMs: parsePositiveInt(env.CODE_REVIEW_CONFIRM_TIMEOUT_MS, 1800000),
    maxFileBytes: parsePositiveInt(env.CODE_REVIEW_MAX_FILE_BYTES, 1048576),
  };
}