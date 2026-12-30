/** Application error type and canonical error codes (architecture detail section 3.2). */

export const ErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  MISSING_API_KEY: 'MISSING_API_KEY',
  BUDGET_EXCEEDED: 'BUDGET_EXCEEDED',
  RATE_LIMITED: 'RATE_LIMITED',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  UPSTREAM_ERROR: 'UPSTREAM_ERROR',
  UPSTREAM_TIMEOUT: 'UPSTREAM_TIMEOUT',
  /**
   * 上游返回了「空轮」：首字节到了、流正常结束，但没有正文、没有推理、没有工具调用，
   * completionTokens 为 0。实测某网关上的 claude-3-5-sonnet 就是这样（firstTokenMs=null）。
   *
   * 单独一个错误码，因为它和「模型选择不做事」长得几乎一样：都会在 run_report 里
   * 表现为 toolCallCount=0 / finishReason=stop。前者该重试或切通道，后者该换模型——
   * 不分开就会把接口故障记成模型能力缺口（失败归因的 behavior 层）。
   */
  UPSTREAM_EMPTY: 'UPSTREAM_EMPTY',
  NOT_FOUND: 'NOT_FOUND',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  // ---- Agent platform additions (spec section 5 / architecture detail 3.2) ----
  AGENT_BUSY: 'AGENT_BUSY',
  SESSION_NOT_FOUND: 'SESSION_NOT_FOUND',
  RECOVERY_CODE_INVALID: 'RECOVERY_CODE_INVALID',
  RECOVERY_LOCKED: 'RECOVERY_LOCKED',
  APPROVAL_NOT_FOUND: 'APPROVAL_NOT_FOUND',
  APPROVAL_EXPIRED: 'APPROVAL_EXPIRED',
  APPROVAL_ALREADY_DECIDED: 'APPROVAL_ALREADY_DECIDED',
  APPROVAL_TOKEN_MISMATCH: 'APPROVAL_TOKEN_MISMATCH',
  APPROVAL_ARGS_MISMATCH: 'APPROVAL_ARGS_MISMATCH',
  APPROVAL_REVISE_LIMIT: 'APPROVAL_REVISE_LIMIT',
  APPROVAL_NOT_REVISABLE: 'APPROVAL_NOT_REVISABLE',
  APPROVAL_ABORTED: 'APPROVAL_ABORTED',
  TOOL_NOT_FOUND: 'TOOL_NOT_FOUND',
  TOOL_DISABLED: 'TOOL_DISABLED',
  TOOL_TIMEOUT: 'TOOL_TIMEOUT',
  MCP_SERVER_NOT_FOUND: 'MCP_SERVER_NOT_FOUND',
  MCP_COMMAND_INVALID: 'MCP_COMMAND_INVALID',
  MCP_CONNECT_FAILED: 'MCP_CONNECT_FAILED',
  // ---- 管理面鉴权（D27）：MCP/插件/检查点/沙箱授权等写面 ----
  MANAGEMENT_FORBIDDEN: 'MANAGEMENT_FORBIDDEN',
  // ---- 可观测面（能力洞察）：工作区快照 / 技能库 ----
  CHECKPOINT_DISABLED: 'CHECKPOINT_DISABLED',
  CHECKPOINT_NOT_FOUND: 'CHECKPOINT_NOT_FOUND',
  CHECKPOINT_PATH_ESCAPE: 'CHECKPOINT_PATH_ESCAPE',
  CHECKPOINT_MANIFEST_INVALID: 'CHECKPOINT_MANIFEST_INVALID',
  SKILL_ALREADY_EXISTS: 'SKILL_ALREADY_EXISTS',
  SKILL_NOT_FOUND: 'SKILL_NOT_FOUND',
  // ---- 制品（artifacts）面板：批次 2.3：服务端 artifacts 只读 API 已裁撤，码保留（注册表向后兼容）----
  ARTIFACT_NOT_FOUND: 'ARTIFACT_NOT_FOUND',
  ARTIFACT_PATH_ESCAPE: 'ARTIFACT_PATH_ESCAPE',
  ARTIFACT_TOO_LARGE: 'ARTIFACT_TOO_LARGE',
  // ---- post-sync-verify 组件新增错误码（任务 8.1）──
  REPORT_NOT_FOUND: 'REPORT_NOT_FOUND',
  REPORT_PARSE_FAILED: 'REPORT_PARSE_FAILED',
  VERIFY_TIMEOUT: 'VERIFY_TIMEOUT',
  // ---- 批次 1.1：散落字面量码补登记（原靠调用点显式 status 兜底，从未进注册表）----
  FORBIDDEN: 'FORBIDDEN', // 会话属其他设备，无权发起运行（agent.controller → 403）
  JUDGE_DEEP_BAD_BASEURL: 'JUDGE_DEEP_BAD_BASEURL', // deep-judge 的 baseUrl 不合法（judge-guards → 400）
  PLAN_NOT_FOUND: 'PLAN_NOT_FOUND', // 计划不存在（plan.controller → 404）
  PLAN_INVALID_TRANSITION: 'PLAN_INVALID_TRANSITION', // 计划非法状态流转（plan.controller → 409）
  PLUGIN_NOT_FOUND: 'PLUGIN_NOT_FOUND', // 插件不存在｜服务端插件 API 已于批次 2.1 裁撤，码保留（注册表向后兼容）
  PLUGIN_ID_EXISTS: 'PLUGIN_ID_EXISTS', // 插件 id 已存在｜服务端插件 API 已于批次 2.1 裁撤，码保留（注册表向后兼容）
  SECURITY_DENIED: 'SECURITY_DENIED', // 沙箱/安全策略硬拒绝（merge / adapt-merge → 403）
  SESSION_ACCESS_DENIED: 'SESSION_ACCESS_DENIED', // 会话越权/未绑定设备；客户端自动恢复触发键（session-access → 403）
  SKILL_LIBRARY_DISABLED: 'SKILL_LIBRARY_DISABLED', // 技能库未启用，写操作拒绝（skill-library → 409）
  SKILL_SECRET_DETECTED: 'SKILL_SECRET_DETECTED', // 技能字段命中密钥模式，拒绝入库（skill-library → 400）
  CHECKPOINT_PRUNED: 'CHECKPOINT_PRUNED', // 快照已被保留策略淘汰，正文不可用（checkpoint.service → 409）
} as const;

export type ErrorCodeValue = (typeof ErrorCode)[keyof typeof ErrorCode];

/**
 * 已知错误码 → 默认 HTTP 状态。
 *
 * 类型是 `Record<ErrorCodeValue, number>`（不是 `Record<string, number>`）：
 * 这样**新增一个 ErrorCode 却忘记配状态会直接编译失败**，而不是运行期静默降级成 500。
 * 这条闸放在类型系统里，比放在注释或 CI 脚本里都早。
 */
const STATUS_BY_CODE: Record<ErrorCodeValue, number> = {
  VALIDATION_ERROR: 400,
  MISSING_API_KEY: 401,
  BUDGET_EXCEEDED: 429,
  RATE_LIMITED: 429,
  PAYLOAD_TOO_LARGE: 413,
  NOT_FOUND: 404,
  UPSTREAM_ERROR: 502,
  UPSTREAM_TIMEOUT: 504,
  UPSTREAM_EMPTY: 502,
  INTERNAL_ERROR: 500,
  AGENT_BUSY: 429,
  SESSION_NOT_FOUND: 404,
  RECOVERY_CODE_INVALID: 404,
  RECOVERY_LOCKED: 423,
  APPROVAL_NOT_FOUND: 404,
  APPROVAL_EXPIRED: 410,
  APPROVAL_ALREADY_DECIDED: 409,
  APPROVAL_TOKEN_MISMATCH: 409,
  APPROVAL_ARGS_MISMATCH: 409,
  APPROVAL_REVISE_LIMIT: 409,
  APPROVAL_NOT_REVISABLE: 409,
  APPROVAL_ABORTED: 409,
  TOOL_NOT_FOUND: 404,
  TOOL_DISABLED: 409,
  TOOL_TIMEOUT: 504,
  MCP_SERVER_NOT_FOUND: 404,
  MCP_COMMAND_INVALID: 400,
  MCP_CONNECT_FAILED: 502,
  MANAGEMENT_FORBIDDEN: 403,
  // 可观测面：能力未开启 / 对象不存在 / 路径越界 / 清单损坏
  CHECKPOINT_DISABLED: 409,
  CHECKPOINT_NOT_FOUND: 404,
  CHECKPOINT_PATH_ESCAPE: 400,
  CHECKPOINT_MANIFEST_INVALID: 400,
  SKILL_ALREADY_EXISTS: 409,
  SKILL_NOT_FOUND: 404,
  // 制品面板：批次 2.3：服务端 artifacts 只读 API 已裁撤，码保留（注册表向后兼容）
  ARTIFACT_NOT_FOUND: 404,
  ARTIFACT_PATH_ESCAPE: 400,
  ARTIFACT_TOO_LARGE: 413,
  // ---- post-sync-verify 组件新增状态映射（任务 8.1）──
  REPORT_NOT_FOUND: 404,
  REPORT_PARSE_FAILED: 400,
  VERIFY_TIMEOUT: 504,
  // ---- 批次 1.1：补登记码默认状态（逐码以调用点显式传入的 status 为准）----
  FORBIDDEN: 403,
  JUDGE_DEEP_BAD_BASEURL: 400,
  PLAN_NOT_FOUND: 404,
  PLAN_INVALID_TRANSITION: 409,
  PLUGIN_NOT_FOUND: 404,
  PLUGIN_ID_EXISTS: 409,
  SECURITY_DENIED: 403,
  SESSION_ACCESS_DENIED: 403,
  SKILL_LIBRARY_DISABLED: 409,
  SKILL_SECRET_DETECTED: 400,
  CHECKPOINT_PRUNED: 409,
};

/** Error with a stable machine-readable code and mapped HTTP status. */
export class AppError extends Error {
  readonly code: ErrorCodeValue;
  readonly status: number;
  readonly details?: Record<string, unknown>;
  /** 该 code 是否在 STATUS_BY_CODE 里登记过；false 表示错码（状态已按 500 兜底）。 */
  readonly knownCode: boolean;

  constructor(code: ErrorCodeValue, message: string, status?: number, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.knownCode = isKnownErrorCode(code);
    this.status = status ?? statusForCode(code);
    this.details = details;
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}

/**
 * 运行时判定：这个字符串是不是登记过的错误码。
 *
 * 为什么需要它：`AppError` 的 code 参数已收紧为 `ErrorCodeValue`（批次 1.1），
 * 编译期就能挡住拼错的码（如 `APPROVAL_ABORT`）；运行期再留这一道，兜住
 * 绕过类型（`as` / JSON 反序列化 / 动态字符串）传进来的未登记码 ——
 * 否则状态会被兜成 500，客户端拿到 500 而不是 409/410，retryable 判定随之走错。
 * 调用方/测试可用 `isKnownErrorCode` 或 `AppError.knownCode` 显式识别这类错码。
 */
export function isKnownErrorCode(code: string): code is ErrorCodeValue {
  return Object.prototype.hasOwnProperty.call(STATUS_BY_CODE, code);
}

/** 错误码 → 默认状态；未登记的码返回 500（与历史行为一致，不抛）。 */
export function statusForCode(code: string): number {
  return isKnownErrorCode(code) ? STATUS_BY_CODE[code] : 500;
}
/*
 * ── 测试运行备注（RSI 审查 NEW2 增补）──────────────────────────────────────
 * 测试目的：错误码 → HTTP 状态的映射必须齐全且稳定；未知码一律 500（不抛）。
 * 运行方式（仓库根）：cd server && node node_modules/vitest/vitest.mjs run \
 *           tests/api-error-shape.test.ts tests/error-handler.test.ts
 * 预期结果：2/2 与 8/8 全绿，错误壳恒为 `{ error: { code, message } }`。
 * 回归护栏（编译期）：新增一个 ErrorCode 却忘记在 STATUS_BY_CODE 配状态 → tsc 直接报错
 *           （Record<ErrorCodeValue, number> 的完备性检查），无需额外脚本。
 * 运行期探针：`new AppError('拼错的码', ...).knownCode === false` 可用于断言「错码未被静默吞掉」。
 */