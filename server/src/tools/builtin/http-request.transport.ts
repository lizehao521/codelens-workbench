/**
 * `http.request` 的传输层：一次请求的 `socket → headers → body` 细节，全部只在这里。
 *
 * 与工具定义（schema / 错误形状 / 重定向策略）分离的理由有两条：
 *  1. 策略可读性：工具文件只留「允许做什么、失败怎么说」，不再夹着 90 行连接细节；
 *  2. 行数棘轮（`scripts/check-file-size.mjs`）：工具文件已在 341 行上限，
 *     新增的「跨源剥凭据」「abort 监听成对摘除」必须靠**净减**落位，不能抬尺子（AGENTS §4）。
 *
 * 安全不变式（改动本文件时必须同时保持）：
 *   - 连接地址只能是 `verdict.addresses[0]`（SSRF 围栏校验过的 IP），不得回退到 hostname 解析；
 *   - 响应头里的 `set-cookie` 一律丢弃，不回显给模型；
 *   - 超过 `HTTP_RESPONSE_CAP` 不是错误：立即以已收字节结算并置 `truncatedBytes`；
 *   - abort 监听必须成对摘除（`detachAbort`），`ctx.signal` 是整轮 run 共享的。
 */

import http from 'node:http';
import https from 'node:https';
import type { UrlVerdictOk } from '../../utils/ssrf-guard.js';

/** 单次响应最多收集的字节数；超限即截断并标记，不是失败。 */
export const HTTP_RESPONSE_CAP = 4_000_000;

export interface RawResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
  truncatedBytes: boolean;
}

/** 把连接钉死在 SSRF 校验过的 IP 上（防 TOCTOU 重绑）。Node ≥20 以 all:true 查解析、要求回
 *  地址数组，只回字符串会让请求 ERR_INVALID_IP_ADDRESS 并被兜底说成网络错误；两种形状都满足。 */
const pinLookup = (address: string, family: 4 | 6) =>
  (_h: string, o: { all?: boolean } | undefined, cb: (...a: unknown[]) => void): void =>
    o?.all === true ? cb(null, [{ address, family }], family) : cb(null, address, family);

export function singleRequest(
  verdict: UrlVerdictOk,
  method: string,
  headers: Record<string, string>,
  body: string | null,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<RawResponse> {
  const url = verdict.url;
  const isHttps = url.protocol === 'https:';
  const transport = isHttps ? https : http;
  const address = verdict.addresses[0]!;

  return new Promise<RawResponse>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let truncatedBytes = false;
    let settled = false;
    /** 收尾时摘掉 abort 监听（req 尚未创建，故先占位）。 */
    let detachAbort = (): void => {};

    const buildHeaders = (res: http.IncomingMessage): Record<string, string> => {
      const out: Record<string, string> = {};
      for (const [key, value] of Object.entries(res.headers)) {
        if (Array.isArray(value)) out[key] = value.join(', ');
        else if (value !== undefined) out[key] = value;
      }
      delete out['set-cookie']; // never leak cookies
      return out;
    };

    const finish = (res: http.IncomingMessage): void => {
      if (settled) return;
      settled = true;
      detachAbort();
      resolve({ status: res.statusCode ?? 0, headers: buildHeaders(res), body: Buffer.concat(chunks), truncatedBytes });
    };

    const fail = (err: Error): void => {
      if (settled) return;
      settled = true;
      detachAbort();
      reject(err);
    };

    const req = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port ? Number(url.port) : isHttps ? 443 : 80,
        path: `${url.pathname}${url.search}`,
        method,
        headers: { ...Object.fromEntries(Object.entries(headers).filter(([k]) => k.toLowerCase() !== 'host')), host: url.host }, // 先剥同名 Host：合并同名头会让上游收到 [调用方值,真值] → 400
        // Pin 住由 SSRF 围栏校验过的地址；family 由**实际连接的地址**决定，不看 hostname 字面形状：
        // 只有 IPv6 记录的域名（hostname 无冒号）配 family=4 会 EINVAL，被兜底归成可重试，模型于是无限重试。
        lookup: pinLookup(address, address.includes(':') ? 6 : 4) as unknown as http.RequestOptions['lookup'],
      },
      (res) => {
        res.on('data', (chunk: Buffer) => {
          if (settled) return;
          total += chunk.byteLength;
          if (total > HTTP_RESPONSE_CAP) {
            // AUDIT-019：超上限不再 req.destroy() 抛成「网络错误」，而是立即以已收
            // 字节结算（truncatedBytes=true），让截断标志作为结果送达 LLM 而非误报重试。
            truncatedBytes = true;
            finish(res);
            req.destroy(); // 停掉后续下载；settled 已挡住 destroy 触发的后续事件
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => finish(res));
        res.on('error', fail);
      },
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error('TIMEOUT')));
    // `setTimeout` 只管「空闲」：持续滴流的上游可以把一次调用拖到无限久。再加一道墙钟上限。
    const wallClock = setTimeout(() => req.destroy(new Error('TIMEOUT')), timeoutMs);
    // 中止路径：`ctx.signal` 是整轮 run 共享的 turnSignal，每次调用都必须成对摘监听，
    // 否则一个 run 里第 11 次 http 调用就触发 MaxListenersExceededWarning，
    // 且已完成的请求会被闭包（持有 req/chunks）一直吊在 signal 上（同仓 sys-exec / executor 都如此）。
    const onAbort = (): void => {
      req.destroy(new Error('ABORTED'));
    };
    // 已经 abort 的 signal 不会再发事件：必须自己走一次，否则请求只能等 30s 超时。
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
    detachAbort = (): void => {
      signal.removeEventListener('abort', onAbort);
      clearTimeout(wallClock);
    };
    req.on('error', fail);
    if (body !== null) req.write(body);
    req.end();
  });
}/*
 * ── 测试运行备注（RSI 审查 NEW6 增补）────────────────────────────────────────
 * 测试目的：`HTTP_RESPONSE_CAP` 附近的截断语义（超限 = 以已收字节结算 + `truncatedBytes=true`，
 *           不是「网络错误」）以及 abort 后立刻 reject。本模块被 `http-request.tool.ts` 独占调用，
 *           没有独立用例，全部经由工具侧用例覆盖。
 * 运行方式（仓库根）：
 *   cd server && npx vitest run tests/http-request-truncate.test.ts tests/http-request-auth.test.ts
 * 预期结果：1/1 + 4/4 通过（本机实跑）。
 * 回归要点：`singleRequest` 每完成/失败一次都必须执行一次 `detachAbort()`；若将来把它改回
 *           内联实现，请保留这条不变式（否则每次调用都会在 `ctx.signal` 上多留一个监听，
 *           >10 次即触发 MaxListenersExceededWarning —— 见 tests/ 里那份「监听器计数」建议断言）。
 */