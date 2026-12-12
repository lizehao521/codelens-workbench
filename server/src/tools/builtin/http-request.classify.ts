/**
 * `http.request` 传输层失败分类器 —— 纯函数，无 IO、无网络、无时间依赖。
 *
 * ── 为什么要从 handler 里抽出来 ──────────────────────────────
 * 旧实现在 `http-request.tool.ts` 的 catch 里内联了两张表和一个兜底：
 *   1. 非法头 errno → invalid_args（正确）；
 *   2. 九个网络 errno 白名单 → network + retryable（正确）；
 *   3. **其余一切** → network + retryable（错）。
 * 第 3 条的后果不是「文案不准」，而是重试语义错位：
 *   · `executor.service.ts` 的重试判据是
 *     `RETRYABLE_KINDS.includes(kind) && error.retryable !== false`，
 *     kind=network 本身就足以触发自动重试；
 *   · 于是 URL 里带 `%zz`（`ERR_UNESCAPED_CHARACTERS`）、带未转义空格这类
 *     **输入错误**也被标成可重试，模型会在同一输入上烧完工具预算才停；
 *   · `kind:'network'` 还会污染「网络可用性」口径（对端主动断开被计成网络故障）。
 *
 * 抽成纯函数的目的不只是「拆文件」：分类一旦是纯函数，
 * **任何一个 errno 归哪一类都能用一行断言钉住**，不必起真服务器、不必打真请求。
 * 这才是把闸门做进架构 —— 以前「给某个错误码断言 kind」的成本高到没人写。
 *
 * ── 三条不变量（改动本文件必须同时保持）──────────────────────
 *   A. 输入错误必为 `invalid_args` 且 `retryable === false`；
 *   B. 传输抖动必为 `network` 且 `retryable === true`；
 *   C. 未归类错误必为 `upstream` 且 `retryable === false`
 *      —— 宁可少重试，也不把未知错误说成网络故障。
 */

import type { ToolErrorKind } from '../../types/error-kind.js';

/**
 * 输入非法类 errno：同一输入重试一万次也一样失败。
 * 新增条目时必须同时确认它**不可能**因为网络状态变化而自行恢复。
 */
export const INVALID_INPUT_ERRNOS: readonly string[] = [
  'ERR_INVALID_HTTP_TOKEN',
  'ERR_HTTP_INVALID_HEADER_VALUE',
  'ERR_INVALID_CHAR',
  'ERR_UNESCAPED_CHARACTERS',
  'ERR_INVALID_URL',
  'ERR_INVALID_ARG_TYPE',
  'ERR_INVALID_ARG_VALUE',
  'ERR_HTTP_INVALID_STATUS_CODE',
];

/** 传输抖动类 errno：同一输入换一次时点可能成功。 */
export const RETRYABLE_NETWORK_ERRNOS: readonly string[] = [
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'EPIPE',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EAI_NODATA',
  'EAI_NONAME',
  'EADDRNOTAVAIL',
  // EINVAL：IPv6 受限环境下的连接失败实测以此码出现（见 transport 层 `pinLookup`
  // 的 family 注释）。归输入错误会让「换个地址族即可恢复」的场景不再重试，
  // 因此刻意保留在可重试集合里 —— 这是一条有实测依据的例外，不是手滑。
  'EINVAL',
];

export type TransportFailureCode = 'TOOL_INVALID_ARGS' | 'TOOL_NETWORK' | 'TOOL_UPSTREAM';

export interface TransportFailureVerdict {
  /** 工具错误码（与 `TOOL_ERROR_KIND` 对齐）。 */
  code: TransportFailureCode;
  kind: ToolErrorKind;
  retryable: boolean;
  /** 面向模型的一句话分类前缀，用于 `summary`。 */
  label: string;
  /** 完整错误消息（含 errno 与原始 message）。 */
  message: string;
  /** 下一步动作：错误只报分类不报下一步，模型只能猜。 */
  suggestion: string;
}

/** 安全提取 errno：非字符串一律当「无 code」，避免 `[object Object]` 进日志。 */
function errCodeOf(err: unknown): string {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' ? code : '';
}

/**
 * 把一次传输层失败归类。
 *
 * @param err       `transport.request` / socket / response 抛出的原始错误
 * @param hostname  已通过 SSRF 校验的目标主机名（仅用于文案，不参与判定）
 */
export function classifyTransportFailure(err: unknown, hostname: string): TransportFailureVerdict {
  const detail = err instanceof Error ? err.message : String(err);
  const errCode = errCodeOf(err);

  if (INVALID_INPUT_ERRNOS.includes(errCode)) {
    return {
      code: 'TOOL_INVALID_ARGS',
      kind: 'invalid_args',
      retryable: false,
      label: '请求参数非法',
      message: `${errCode}：${detail}`,
      suggestion: '修正 URL 中的非法字符（未转义的 %、裸空格）或请求头名称/值后重试；这不是网络故障，自动重试无效',
    };
  }

  if (RETRYABLE_NETWORK_ERRNOS.includes(errCode)) {
    return {
      code: 'TOOL_NETWORK',
      kind: 'network',
      retryable: true,
      label: '网络错误',
      message: `无法连接 ${hostname}：${errCode} (${detail})`,
      suggestion: '目标网络不可达或连接被重置，稍后可重试；持续失败请检查目标地址与网络策略',
    };
  }

  return {
    code: 'TOOL_UPSTREAM',
    kind: 'upstream',
    retryable: false,
    label: '上游错误',
    message: `未能归类的传输失败${errCode ? `（${errCode}）` : ''}：${detail}`,
    suggestion: '核对参数与环境后重试；未归类的错误不自动重试，避免在没有新信息时重复同一调用',
  };
}

/*
 * ── 测试运行备注（RSI 审查 NEW10 增补）──────────────────────────────────────
 * 测试目的：
 *   1. 钉住三个分类不变式：输入类 → invalid_args/不可重试、网络类 → network/可重试、
 *      未知类 → upstream/不可重试（防「兜底又把未知错误说成网络故障」回归）；
 *   2. 钉住表与函数的一致性：`INVALID_INPUT_ERRNOS` / `RETRYABLE_NETWORK_ERRNOS`
 *      的每个成员都必须真的落在对应分类里 —— 新增表项忘了接线会被断言抓到；
 *   3. 钉住边界：`err` 为 `null` / 非 Error / code 非字符串时不得抛错。
 * 运行方式（仓库根）：
 *   cd server && node --import tsx ../tmp/rsi-probe25.ts
 *   或（已有判据套件）：cd server && node node_modules/vitest/vitest.mjs run \
 *     tests/self-upgrade/http-invalid-header-kind.test.ts --reporter=dot
 * 预期结果：probe25 输出 `PASS 11/11`；判据套件 `http-invalid-header-kind` 全绿；
 *   若把 `classifyTransportFailure` 的兜底分支改回 `network/retryable:true`，
 *   probe25 至少 2 条转红（未知 errno + 无 code 两条），证明断言不是恒真。
 */