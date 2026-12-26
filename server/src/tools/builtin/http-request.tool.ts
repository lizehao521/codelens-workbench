/**
 * http.request — external HTTP/HTTPS with the five-fold SSRF guard
 * (spec 7.6.1): protocol allowlist → credential rejection → DNS-resolve-then-check
 * every record → connect to the validated IP only (no TOCTOU rebind) → per-hop
 * revalidation on manual redirects. Response bodies are byte-capped.
 *
 * 结构（轮 65 · C17 拆阶段）：入参校验 / 失败与结果形状等纯函数在
 * `http-request.outcome.ts`；本文件只留「逐跳执行（followRedirects）+ 工具定义」。
 */

import { singleRequest, type RawResponse } from './http-request.transport.js';
import type { ToolDefinition, ToolOutcome } from '../../types/tool.js';
import {
  MAX_REDIRECTS,
  isVerdictOk,
  validateRedirect,
  validateTarget,
  type UrlVerdictOk,
} from '../../utils/ssrf-guard.js';
import {
  METHODS,
  buildHttpOutcome,
  buildRequestHeaders,
  classifyHopError,
  dropEntityHeaders,
  isDowngradeToGet,
  parseRequestArgs,
  redirectLocation,
  scopeRedirectCredentials,
  securityDeniedOutcome,
  tooManyRedirectsOutcome,
} from './http-request.outcome.js';

export { HTTP_RESPONSE_CAP } from './http-request.transport.js';

interface RedirectInput {
  verdict: UrlVerdictOk;
  method: string;
  body: string | null;
  headers: Record<string, string>;
  timeoutMs: number;
  signal: AbortSignal;
  reportProgress: (stage: string, message?: string) => void;
}

type RedirectOutcome =
  | { ok: true; response: RawResponse; method: string; hostname: string; credentialsDropped: boolean }
  | { ok: false; outcome: ToolOutcome };

/** 逐跳执行 + 每跳重校验（≤ MAX_REDIRECTS 跳）。 */
async function followRedirects(input: RedirectInput): Promise<RedirectOutcome> {
  let verdict = input.verdict;
  let currentMethod = input.method;
  let currentBody = input.body;
  let currentHeaders = input.headers;
  let hops = 0;
  /** 跨源跳转是否真的剥掉过凭据头（作为可观测事实回给调用方）。 */
  let credentialsDropped = false;

  for (;;) {
    let res: RawResponse;
    try {
      res = await singleRequest(verdict, currentMethod, currentHeaders, currentBody, input.timeoutMs, input.signal);
    } catch (err) {
      const failure = classifyHopError(err, verdict.hostname, input.timeoutMs);
      if (!failure) throw err;
      return { ok: false, outcome: failure };
    }

    const location = redirectLocation(res);
    if (location === null) {
      return { ok: true, response: res, method: currentMethod, hostname: verdict.hostname, credentialsDropped };
    }
    if (hops >= MAX_REDIRECTS) return { ok: false, outcome: tooManyRedirectsOutcome(MAX_REDIRECTS) };
    hops += 1;
    const nextVerdict = await validateRedirect(location, verdict.url);
    if (!isVerdictOk(nextVerdict)) {
      return { ok: false, outcome: securityDeniedOutcome(nextVerdict.message ?? '重定向目标被安全策略拒绝') };
    }
    const scoped = scopeRedirectCredentials(currentHeaders, verdict.url, nextVerdict.url);
    if (scoped.dropped) credentialsDropped = true;
    currentHeaders = scoped.headers;
    if (isDowngradeToGet(res.status, currentMethod)) {
      currentMethod = currentMethod === 'HEAD' ? 'HEAD' : 'GET';
      currentBody = null;
      currentHeaders = dropEntityHeaders(currentHeaders);
    }
    verdict = nextVerdict;
    input.reportProgress('redirecting', `跟随重定向到 ${verdict.hostname}`);
  }
}

export const httpRequestTool: ToolDefinition = {
  name: 'http.request',
  wireName: 'http_request',
  displayName: 'HTTP 请求',
  category: 'http',
  description:
    '向外部 HTTP/HTTPS 服务发起请求（默认仅 https）。GET/HEAD 直接执行；POST/PUT/PATCH/DELETE 需要用户确认。重定向逐跳校验（≤3 跳），响应体截断到上限，不回传 set-cookie。',
  inputSchema: {
    type: 'object',
    properties: {
      url: { type: 'string', description: '目标 URL（http/https）', maxLength: 2048 },
      method: { type: 'string', enum: [...METHODS], description: 'HTTP 方法，缺省 GET' },
      headers: { type: 'object', description: '请求头（键值均为字符串）', additionalProperties: { type: 'string' } },
      body: { type: 'string', description: '请求体（字符串）', maxLength: 1000000 },
      timeoutMs: { type: 'number', description: '超时毫秒，≤30000，缺省 10000', minimum: 1, maximum: 30000 },
    },
    required: ['url'],
    additionalProperties: false,
  },
  timeoutMs: 30000,
  risk: 'low',
  approvalMode: 'none',
  source: 'builtin',
  idempotent: false,
  maxResultChars: 4000,
  enabled: () => true,
  handler: async (args, ctx) => {
    const parsed = parseRequestArgs(args);
    if (!parsed.ok) return parsed.outcome;
    const { method, timeoutMs, rawHeaders } = parsed.value;
    const headers = buildRequestHeaders(rawHeaders);
    const body = args.body === undefined ? null : String(args.body);

    const target = await validateTarget(String(args.url ?? ''));
    if (!isVerdictOk(target)) {
      return securityDeniedOutcome(target.message ?? '目标被安全策略拒绝');
    }
    ctx.reportProgress('connecting', `请求 ${target.hostname}`);
    const followed = await followRedirects({
      verdict: target,
      method,
      body,
      headers,
      timeoutMs,
      signal: ctx.signal,
      reportProgress: ctx.reportProgress,
    });
    if (!followed.ok) return followed.outcome;
    return buildHttpOutcome(followed.response, followed.method, followed.hostname, followed.credentialsDropped);
  },
};
/*
 * ── 测试运行备注（RSI 审查 NEW6 增补）────────────────────────────────────────
 * 测试目的：
 *   1) 出站安全：协议白名单 / 凭据拒绝 / DNS 校验 / **跨源跳转剥凭据** / 每跳重校验（ssrf-guard 五重）；
 *   2) 结果形状：响应头掩码（`SENSITIVE_HEADER_RE`）、body 截断与 `truncatedBytes` 的一致；
 *   3) 生命周期：abort 后请求必须立刻 reject（不得等 30s 超时），且 **必须摘掉 signal 上的监听**。
 * 运行方式（仓库根）：
 *   cd server && npx vitest run tests/http-request-auth.test.ts tests/http-request-truncate.test.ts tests/ssrf-guard.test.ts
 * 预期结果：三份全绿（本机实跑 2026-12-11：auth 4/4、truncate 1/1、ssrf-guard 11/11；
 *          后续以实跑输出为准，别把数字当规范）。
 * 已知缺口（本轮新增修复尚无官方用例）：
 *   跨源剥凭据只在 `tests/` 之外被验证过 —— 该目录人所有，需人工 promote 后补
 *   `tests/http-request-redirect-credentials.test.ts`。在此之前用纯函数探针复核：
 *   cd server && node --experimental-strip-types --input-type=module -e \
 *     "import('./src/utils/redirect-headers.ts').then(m=>console.log(JSON.stringify(
 *       m.stripCrossOriginCredentials({Authorization:'x'},new URL('https://a.com'),new URL('https://b.com')))))"
 *   → 期望输出 `{}`（Authorization 被剥掉）。
 * 监听器断言（回归要点）：连续 N 次调用后 `ctx.signal` 上的 abort 监听数应回到基线；
 *   旧实现每次调用 +1（`signal.addEventListener` 从不 remove），>10 次即触发 Node 的
 *   MaxListenersExceededWarning —— 这条断言能把「又忘了 remove」直接钉死。
 *//*
 * ── 测试运行备注（RSI 审查 NEW10 增补）──────────────────────────────────────
 * 测试目的：
 *   1. 钉住传输错误三分：输入错误 → `invalid_args` 且不可重试；传输抖动 →
 *      `network` 且可重试；未归类 → `upstream` 且**不可重试**（旧实现兜底成
 *      `network + retryable:true`，模型会在一必然失败的输入上烧完工具预算）；
 *   2. 钉住「表与实现一致」：`INVALID_INPUT_ERRNOS` / `RETRYABLE_NETWORK_ERRNOS`
 *      每个成员都必须真的落在对应分类里（新增 errno 忘了接线会被断言抓到）；
 *   3. 钉住非法头路径仍归 `invalid_args`（与 exemplar
 *      `http-invalid-header-kind` 同族，防止这次重构把它改回去）。
 * 运行方式（仓库根，三选一）：
 *   · 纯函数层探针：cd server && node --import tsx ../tmp/rsi-probe25.ts
 *   · 判据套件：    cd server && node node_modules/vitest/vitest.mjs run \
 *                     tests/self-upgrade/http-invalid-header-kind.test.ts --reporter=dot
 *   · 冒烟 + 截断 + 鉴权：cd server && node node_modules/vitest/vitest.mjs run \
 *                     tests/tools/http-request.smoke.test.ts \
 *                     tests/http-request-truncate.test.ts \
 *                     tests/http-request-auth.test.ts --reporter=dot
 * 预期结果：
 *   · probe25 `PASS 18/18`（11 条属于本模块：三分 + 表一致性 + 表无交集 + 空输入）；
 *   · `http-invalid-header-kind` 6/6 绿（本轮实测 6/6）；
 *   · 反证：把 `classifyTransportFailure` 的兜底改回 `network/retryable:true`，
 *     probe25 至少 2 条（未知 errno、无 code 的 Error）转红 —— 已实测确认，
 *     断言不是恒真。
 */
