/**
 * 跨源重定向的出站凭据清理（RFC 9110 §15.4 + Fetch 规范 §"redirect" 的等价物）。
 *
 * 为什么需要独立模块：`http.request` 的出站头是「VERBATIM 直传」（认证调用必需，
 * 见工具内注释），因此**唯一**能拦住凭据外泄的地方就是跟随时的那一次判定。
 * 这个判定是纯函数，可单测、可被其它出站工具（MCP / web.search）复用。
 *
 * 已知缺陷（本模块即为其修复）：旧实现跟随重定向时只过滤 `content-type` /
 * `content-length`，跳转到另一个主机时 `Authorization` / `Cookie` / `X-Api-Key`
 * 会原样发给新主机 —— 对方只要返回一个 302 就能收到调用方的凭据。
 */

/**
 * 需要跨源剥离的头（小写）。
 *
 * 与 `http-request.tool.ts` 的 `SENSITIVE_HEADER_RE`（用于**响应**掩码）刻意分开：
 * 两者语义不同 —— 响应掩码是「别把上游凭据回显给模型」，出站剥离是「别把调用方凭据交给新主机」。
 */
export const CROSS_ORIGIN_CREDENTIAL_HEADERS: readonly string[] = [
  'authorization',
  'proxy-authorization',
  'cookie',
  'cookie2',
  'x-api-key',
  'api-key',
  'x-auth-token',
  'x-auth-key',
  'x-access-token',
  'x-csrf-token',
  'x-xsrf-token',
  // R16-C2（P-02）：云厂商的「裸 *-key」凭据头 —— 显式登记，不放宽成 `*-key` 通配。
  // 理由：裸 `*-key` 通配会误伤 cache-key / idempotency-key / x-vendor-key 一类普通头；
  // 这些头是已知凭据（Azure APIM 订阅密钥 / Azure Functions 密钥），登记后跨源必剥。
  'ocp-apim-subscription-key',
  'x-subscription-key',
  'x-functions-key',
];

/** 默认端口归一化后比较：`https://a.com` 与 `https://a.com:443` 是同源。 */
function effectivePort(url: URL): string {
  if (url.port !== '') return url.port;
  if (url.protocol === 'https:') return '443';
  if (url.protocol === 'http:') return '80';
  return '';
}

/** 同源判定：scheme + host + (归一化) port 三者全等。 */
export function isSameOrigin(from: URL, to: URL): boolean {
  return (
    from.protocol === to.protocol &&
    from.hostname.toLowerCase() === to.hostname.toLowerCase() &&
    effectivePort(from) === effectivePort(to)
  );
}

/**
 * 跨源时剥离凭据头；同源时保留全部头。
 *
 * **一律返回新对象**：同源分支若返回原引用，两条路径的可变性语义就分叉了 ——
 * 调用方在判定之后原地补头（`content-length` 等）时，只会在同源这一路改到
 * 上一跳的对象，于是「只有同源才出问题」的偶发缺陷。
 *
 * @param headers 当前跳转的出站头
 * @param from 上一跳的 URL
 * @param to 本跳的 URL
 */
export function stripCrossOriginCredentials(
  headers: Record<string, string>,
  from: URL,
  to: URL,
): Record<string, string> {
  const sameOrigin = isSameOrigin(from, to);
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (!sameOrigin && CROSS_ORIGIN_CREDENTIAL_HEADERS.includes(lower)) continue;
    // 枚举表可以不全，模式不能漏：x-goog-api-key / x-amz-security-token / *-token 等
    // 云厂商与自定义凭据头按「分隔符 + 敏感词」兜住（不误伤 tokenizer 这类同前缀词）。
    // 裸 *-key（无 api-key 词根、无分隔符敏感词）**不做通配** —— 会误伤 cache-key /
    // idempotency-key 一类普通头；已知的 Azure 裸 *-key 凭据头走上面的显式枚举登记。
    if (!sameOrigin && /(?:^|[-_])(api[-_]?key|token|secret|password|passwd|credential|signature|authorization)(?:[-_]|$)/i.test(lower)) continue;
    out[key] = value;
  }
  return out;
}

/*
 * ── 测试运行备注 ────────────────────────────────────────────────────────────
 * 测试目的：跨源跳转必须丢掉凭据头、同源跳转必须保留；默认端口归一化不能把
 *           `https://a.com` 与 `https://a.com:443` 判成跨源（否则每次跳转都悄悄掉认证）。
 * 运行方式（仓库根）：
 *   cd server && npx vitest run tests/redirect-headers.test.ts
 *   （用例已 promote 到 `server/tests/redirect-headers.test.ts`；R40-C4 校正旧注记
 *     「该用例目前不在 tests/ 里」——那句是 R16 之前的状态）
 * 探针（无需 tsx，Node ≥22.6 直跑 TS；一行执行，避免续行符）：
 *   cd server && node --experimental-strip-types --input-type=module -e "import('./src/utils/redirect-headers.ts').then(m=>{const a=new URL('https://a.com/x');const b=new URL('https://b.com/y');console.log(JSON.stringify(m.stripCrossOriginCredentials({Authorization:'Bearer t',Accept:'text/plain'},a,b)));})"
 * 预期结果：
 *   - 跨源：`{"Accept":"text/plain"}`（无 Authorization）
 *   - 同源（`https://a.com:443` → `https://a.com/z`）：**内容等同**的新对象，含 Authorization
 *   - 同源调用返回的引用与原对象不同（`!==`）：这是本轮刻意固定的语义，避免调用方原地 mutate 串到上一跳
 *   - `isSameOrigin(new URL('http://a.com'), new URL('https://a.com'))` → false（scheme 变化也算跨源）
 */