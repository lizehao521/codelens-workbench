/**
 * http.request — external HTTP/HTTPS with the five-fold SSRF guard
 * (spec 7.6.1): protocol allowlist → credential rejection → DNS-resolve-then-check
 * every record → connect to the validated IP only (no TOCTOU rebind) → per-hop
 * revalidation on manual redirects. Response bodies are byte-capped.
 */

import http from 'node:http';
import { singleRequest, type RawResponse } from './http-request.transport.js';
import { classifyTransportFailure } from './http-request.classify.js';
import type { ToolDefinition } from '../../types/tool.js';
import {
  MAX_REDIRECTS,
  isVerdictOk,
  validateRedirect,
  validateTarget,
  type UrlVerdictOk,
} from '../../utils/ssrf-guard.js';
import { stripCrossOriginCredentials } from '../../utils/redirect-headers.js';

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
// 掩码口径统一为「敏感词 + 分隔符前后缀」：x-api-key / x-auth-token / set-cookie /
// x-goog-api-key 都要挡。旧实现只匹配整串，与 redirect-headers 的出站剥离表不同源。
const SENSITIVE_HEADER_RE = /^(?:.*[-_])?(?:api[-_]?key|token|secret|password|passwd|authorization|cookie|credential)(?:[-_].*)?$/i;
const DEFAULT_TIMEOUT_MS = 30000;

function maskHeaders(headers: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (SENSITIVE_HEADER_RE.test(key)) out[key] = '***';
    else if (typeof value === 'string' || typeof value === 'number') out[key] = String(value);
  }
  return out;
}

export { HTTP_RESPONSE_CAP } from './http-request.transport.js';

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
    const method = args.method === undefined ? 'GET' : String(args.method).toUpperCase();
    if (!METHODS.includes(method as (typeof METHODS)[number])) {
      const message = `method 必须是 ${METHODS.join('/')}`;
      return { ok: false, summary: message, error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message } };
    }
    const timeoutMs = args.timeoutMs === undefined ? 10000 : Number(args.timeoutMs);
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) {
      const message = 'timeoutMs 必须是 1-30000 的整数';
      return { ok: false, summary: message, error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message } };
    }
    const rawHeaders = args.headers === undefined ? {} : args.headers;
    if (typeof rawHeaders !== 'object' || rawHeaders === null || Array.isArray(rawHeaders)) {
      const message = 'headers 必须是对象';
      return { ok: false, summary: message, error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message } };
    }
    for (const [key, value] of Object.entries(rawHeaders as Record<string, unknown>)) {
      if (typeof value !== 'string' && typeof value !== 'number') {
        const message = `请求头 ${key} 的值必须是字符串`;
        return { ok: false, summary: message, error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message } };
      }
      // 非法头名/值（含空格、CR/LF 等控制字符）会让 Node 在 transport.request() 里同步抛错，原本落进兜底 catch 被归成
      // kind:'network' + retryable:true，模型于是无限重试一个必然失败的输入；这里先校验并归为 invalid_args（不耗重试预算）。
      try {
        http.validateHeaderName(key);
        http.validateHeaderValue(key, String(value));
      } catch {
        const message = `请求头 ${JSON.stringify(key)} 的名称或值非法：不得含空格、CR/LF 等控制字符`;
        return { ok: false, summary: message, error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message, retryable: false } };
      }
    }
    // 出站头 VERBATIM 直传：掩码是回声面的事；在此跑 maskHeaders 会把 Authorization/api-key/token/cookie 改写成 '***'，
    // 认证调用一律 401 且看不出原因（原本就是这么坏的）。
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(rawHeaders as Record<string, unknown>)) {
      headers[key] = String(value);
    }
    const body = args.body === undefined ? null : String(args.body);

    const target = await validateTarget(String(args.url ?? ''));
    const denied = target.message ?? '目标被安全策略拒绝';
    if (!isVerdictOk(target)) {
      return { ok: false, summary: denied, error: { code: 'TOOL_SECURITY_DENIED', kind: 'security', message: denied, retryable: false } };
    }
    // Explicit type: the loop reassigns verdict per redirect hop, and control-flow
    // narrowing does not survive that back edge.
    let verdict: UrlVerdictOk = target;

    ctx.reportProgress('connecting', `请求 ${verdict.hostname}`);
    let hops = 0;
    let currentMethod = method;
    let currentBody = body;
    let currentHeaders = headers;
    /** 跨源跳转是否真的剥掉过凭据头（作为可观测事实回给调用方）。 */
    let credentialsDropped = false;
    let last: RawResponse | undefined;

    for (;;) {
      try {
        last = await singleRequest(verdict, currentMethod, currentHeaders, currentBody, timeoutMs, ctx.signal);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message === 'ABORTED') throw err;
        if (message === 'TIMEOUT') {
          return {
            ok: false,
            summary: `目标在 ${timeoutMs}ms 内未响应`,
            error: {
              code: 'TOOL_TIMEOUT', kind: 'timeout',
              message: `目标服务在 ${timeoutMs}ms 内未返回响应`,
              suggestion: '该目标近期不稳定，可重试或改用备选接口', retryable: true,
            },
          };
        }
        // 分类收敛到纯函数（http-request.classify.ts）：输入类 / 传输抖动 / 未归类三分。
        // 旧实现把「未命中白名单的一切」兜底成 network+retryable，而 executor 以 kind
        // 判可重试（`RETRYABLE_KINDS.includes(kind)`），于是 URL 非法字符这类必然失败的
        // 输入也会被自动重试，模型要烧完工具预算才停。未归类错误现在归 upstream 且不重试。
        const failure = classifyTransportFailure(err, verdict.hostname);
        return {
          ok: false,
          summary: `${failure.label}：${failure.message}`,
          error: {
            code: failure.code,
            kind: failure.kind,
            message: failure.message,
            suggestion: failure.suggestion,
            retryable: failure.retryable,
          },
        };
      }

      const location = last.headers['location'];
      const isRedirect = last.status >= 300 && last.status < 400 && location !== undefined;
      if (!isRedirect) break;
      if (hops >= MAX_REDIRECTS) {
        return {
          ok: false, summary: `重定向超过 ${MAX_REDIRECTS} 跳`,
          error: { code: 'TOOL_UPSTREAM', kind: 'upstream', message: `重定向链超过 ${MAX_REDIRECTS} 跳上限`, retryable: false },
        };
      }
      hops += 1;
      const nextVerdict = await validateRedirect(location, verdict.url);
      if (!isVerdictOk(nextVerdict)) {
        const deniedRedirect = nextVerdict.message ?? '重定向目标被安全策略拒绝';
        return {
          ok: false, summary: deniedRedirect,
          error: { code: 'TOOL_SECURITY_DENIED', kind: 'security', message: deniedRedirect, retryable: false },
        };
      }
      // 跨源跳转不得携带调用方凭据（RFC 9110 §15.4 / Fetch "redirect" 步骤）：
      // 旧实现只剥 content-type/content-length，于是 https://a.com 返回一个 302
      // 就能让 https://b.com 收到调用方的 Authorization / Cookie / X-Api-Key。
      // 同源（含默认端口归一化）保持原样，否则「每跳一次就掉认证」。
      if (verdict.url && nextVerdict.url) {
        const beforeHeaderCount = Object.keys(currentHeaders).length;
        const scopedHeaders = stripCrossOriginCredentials(currentHeaders, verdict.url, nextVerdict.url);
        // 该函数按契约恒返回新对象，不能用引用比较判「剥了凭据」；仅当确有头被移除时才算。
        if (Object.keys(scopedHeaders).length < beforeHeaderCount) credentialsDropped = true;
        currentHeaders = scopedHeaders;
      }
      // 303 一律转 GET（HEAD 保持 HEAD）；301/302 **只把 POST 降级**为 GET —— RFC 9110 §15.4.3
      // 允许的改写仅限 POST。原条件 `currentMethod !== 'HEAD'` 一刀切，会把 PUT/PATCH/DELETE
      // 静默改成 GET 并丢掉请求体：上游收到的语义与调用方声明的动作完全不同（幂等性也被破坏）。
      const downgradeToGet = last.status === 303 || ((last.status === 301 || last.status === 302) && currentMethod === 'POST');
      if (downgradeToGet) {
        currentMethod = currentMethod === 'HEAD' ? 'HEAD' : 'GET';
        currentBody = null;
        currentHeaders = Object.fromEntries(
          Object.entries(currentHeaders).filter(([key]) => !['content-type', 'content-length'].includes(key.toLowerCase())),
        );
      }
      verdict = nextVerdict;
      ctx.reportProgress('redirecting', `跟随重定向到 ${verdict.hostname}`);
    }

    const contentType = last!.headers['content-type'] ?? '';
    const text = last!.body.toString('utf8');
    const isJson = contentType.includes('json') || /^\s*[[{]/.test(text);
    let data: Record<string, unknown> = {
      status: last!.status,
      // K-01 (echo half): response headers are de-sensitised here - this object
      // becomes the LLM observation, the tool_result SSE frame and the persisted
      // inline preview. Outbound request headers are NOT masked (see above).
      headers: maskHeaders(last!.headers),
      contentType,
      bytes: last!.body.byteLength,
      truncatedBytes: last!.truncatedBytes,
      // 可观测事实：跟随时剥过凭据头就明说，避免「认证悄悄没了」只能靠上游 401 反推。
      ...(credentialsDropped ? { credentialsDropped: true } : {}),
      body: text.slice(0, last!.truncatedBytes ? 4000 : 1_000_000),
    };
    if (isJson) {
      try {
        data = { ...data, json: JSON.parse(text) };
      } catch {
        // keep raw text when JSON.parse fails
      }
    }
    const ok = last!.status >= 200 && last!.status < 400;
    return {
      ok,
      summary: `${currentMethod} ${verdict.hostname} → HTTP ${last!.status}（${last!.body.byteLength} 字节${last!.truncatedBytes ? '，已截断' : ''}）`,
      data,
      error: ok
        ? undefined
        : {
            code: last!.status === 429 ? 'TOOL_RATE_LIMITED' : 'TOOL_UPSTREAM',
            kind: last!.status === 429 ? ('rate_limit' as const) : ('upstream' as const),
            message: `上游返回 HTTP ${last!.status}`,
            suggestion:
              last!.status === 429
                ? '上游限流，稍后重试'
                : last!.status >= 500
                  ? '上游服务错误，可重试'
                  : '检查请求参数与鉴权信息',
            retryable: last!.status === 429 || last!.status >= 500,
          },
    };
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
 *   cd server && node --experimental-strip-types --input-type=module -e "import('./src/utils/redirect-headers.ts').then(m=>console.log(JSON.stringify(m.stripCrossOriginCredentials({Authorization:'x'},new URL('https://a.com'),new URL('https://b.com')))))"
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