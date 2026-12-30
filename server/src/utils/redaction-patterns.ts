/**
 * 服务端脱敏清单的单一来源（F-15）。
 *
 * 为什么需要：error-handler / request-log / logger / mcp-manager 四处各自维护一份
 * 「什么算敏感」的正则，语义已分叉 —— 尤其 error-handler 的 SECRET_KEY_RE 未锚定
 * （子串 test），把 promptTokens / totalTokens / tokenCount 这类合法指标键整键丢弃。
 * 本模块把四类语义收敛到一处，各消费方只 import 常量，不再本地定义：
 *   - SENSITIVE_FIELD_RE        → error-handler：响应 details 的字段名；
 *   - SENSITIVE_QUERY_RE        → request-log：URL 查询参数名；
 *   - CREDENTIAL_TEXT_PATTERNS  → logger：日志文本里的明文凭据掩码；
 *   - SENSITIVE_ENV_RE          → mcp-manager：子进程继承环境变量里要剥离的机密键。
 */

/**
 * 「本身就是凭据」的名字清单（分隔符变体由 [_-]? 统一吸收：apiKey / api_key / api-key）。
 * 不含 `key` / `code` / `recovery` 这类过宽的名字 —— 它们只出现在 SENSITIVE_QUERY_RE。
 */
const FIELD_BASE = [
  'api[_-]?key',
  'access[_-]?token',
  'refresh[_-]?token',
  'id[_-]?token',
  'device[_-]?token',
  'recovery[_-]?code',
  'client[_-]?secret',
  'private[_-]?key',
  'token',
  'secret',
  'password',
  'passwd',
  'authorization',
  'credential',
  'signature',
  'sig',
  'auth',
].join('|');

/**
 * 响应 details 的敏感字段名：**整名锚定**（^...$）+ 任意单词前缀 + 凭据后缀。
 *
 * 为什么锚定结尾：旧实现未锚定，`promptTokens` / `totalTokens` / `tokenCount` 命中子串
 * `token` 被整键丢弃 —— 这些是合法指标键，不是凭据（F-15 修复点）。
 * 为什么前缀是**排除式**而不是白名单：旧白名单只放行 my|user|app|server|client|db|oauth，
 * `upstreamApiKey` / `openaiApiKey` / `adminToken` / `bearerToken` / `sessionToken` /
 * `x-api-key` 这类调用方自命名的凭据会被漏放；改为任意 `[a-z0-9]+[_-]?` 前缀，
 * 只排除分页游标词头（`pageToken` / `nextPageToken` / `continuationToken` / `cursorToken`
 * 必须保留 —— request-log 既有契约）。
 * 为什么允许尾部后缀：覆盖 `secretKey` / `passwordHash` / `apiKey` 这类「凭据名 + 后缀」形态。
 * 负例由 tests/redaction-patterns.test.ts 钉死（含「改回未锚定就该红」的反证）。
 */
export const SENSITIVE_FIELD_RE = new RegExp(
  `^(?!(?:page|next|prev|continuation|cursor)[_-]?)(?:[a-z0-9]+[_-]?)?(?:${FIELD_BASE})` +
    `(?:[_-]?(?:key|hash|id|token|secret))?$`,
  'i',
);

/**
 * URL 查询参数名用的敏感清单：整名锚定，**不放宽驼峰前缀**（pageToken 必须保留）。
 * 比 FIELD_BASE 多 `key` / `code` / `recovery` 三个单段名 —— 它们在查询串里就是凭据，
 * 在 details 字段名里却太宽（如 `code`、`key` 可能是普通字段）。
 */
export const SENSITIVE_QUERY_RE = new RegExp(`^(?:${FIELD_BASE}|key|code|recovery)$`, 'i');

/**
 * 日志文本里的明文凭据掩码：只替换明确的凭据形态（Bearer / sk- / key=value），
 * 不触碰普通英文或中文消息。类型为 [正则, 替换串]，按序 replace。
 */
export const CREDENTIAL_TEXT_PATTERNS: Array<[RegExp, string]> = [
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 ***'],
  [/\bsk-[A-Za-z0-9_-]{8,}/g, 'sk-***'],
  [
    /(\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|authorization)\b["']?\s*[:=]\s*["']?)([^\s&"',;)}\]]+)/gi,
    '$1***',
  ],
];

/**
 * 子进程继承环境变量里要剥离的机密键：用**词边界**（^ 或 [_-] 分隔的独立段）而非子串，
 * 避免误杀 MONKEY / KEYBOARD_LAYOUT / AUTHOR_NAME / XAUTHORITY 等仅「包含」敏感词
 * 的正常变量。命中形如 API_KEY / TOKEN / xxx_SECRET / PASSWORD / AUTH_TOKEN。
 */
export const SENSITIVE_ENV_RE = /(^|[_-])(key|token|secret|password|auth|credential)([_-]|$)/i;
