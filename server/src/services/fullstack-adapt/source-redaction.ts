/**
 * fullstack-adapt 对抗 prompt 源码脱敏（轮 20 · R20-C3 / C-04）。
 *
 * 为什么需要：`.env.example` 自轮 19 C4 起会被扫描进 sources（config-consistency 的
 * 键名对齐需要它），而 FullstackAdversaryService 把 sources 全文拼进 primary /
 * challenger 两条 prompt 送上游 LLM。模板按约定「不含真实密钥」，但真实工程里
 * 「就地填好 .env.example 再忘了改回去」很常见 → 敏感键的**值**会随 prompt 外发。
 *
 * 口径（刻意收窄，避免误伤）：
 *  - 只对 `.env.example` 模板做脱敏（其它 .ts/.tsx/.json 原样，不碰源码语义）；
 *  - 只打码敏感键（按 `_`/`-` 分词后命中 KEY/TOKEN/SECRET/PASSWORD/…）的**值** → `***`；
 *    键名、注释、空值行、非敏感配置（HOST/PORT/URL/MODEL…）全部保留 —— 键名对齐与
 *    配置比对仍可做；
 *  - 逐行映射，不吞行、不改行数。
 * `.env` / `.env.local` 等真实密钥文件仍由 adapt-file-scanner 判 UNSUPPORTED（不进 sources）。
 */

/** 敏感键分词命中表（大写比较）。 */
const SENSITIVE_KEY_TOKENS: ReadonlySet<string> = new Set([
  'KEY', 'APIKEY', 'TOKEN', 'SECRET', 'SECRETS', 'PASSWORD', 'PASSWD',
  'CREDENTIAL', 'CREDENTIALS', 'SIGNATURE', 'AUTH', 'PRIVATE',
]);

/** env 赋值行：可选 `export ` 前缀 + 键名 + `=` + 值。 */
const ENV_ASSIGN_LINE = /^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_]*)(\s*=\s*)(.*)$/;

const ENV_EXAMPLE_BASENAME = '.env.example';

/** 键名是否敏感：按 `_` / `-` 分词，任一段命中敏感词（大小写不敏感）。 */
export function isSensitiveEnvKey(key: string): boolean {
  return key
    .split(/[_-]/)
    .some((token) => SENSITIVE_KEY_TOKENS.has(token.toUpperCase()));
}

/** 模板文本脱敏：敏感键的值 → `***`；注释行/空值行/非赋值行/非敏感键原样。 */
export function redactEnvTemplateContent(content: string): string {
  return content
    .split('\n')
    .map((line) => {
      if (line.trimStart().startsWith('#')) return line;
      const m = ENV_ASSIGN_LINE.exec(line);
      if (!m) return line;
      const [, indent = '', key = '', eq = '', value = ''] = m;
      if (!isSensitiveEnvKey(key)) return line;
      return value.trim() === '' ? line : `${indent}${key}${eq}***`;
    })
    .join('\n');
}

/** 仅 `.env.example` 模板做脱敏；其它文件原样返回（避免误伤源码语义）。 */
export function sanitizeSourceForPrompt(relativePath: string, content: string): string {
  const base = relativePath
    .slice(Math.max(relativePath.lastIndexOf('/'), relativePath.lastIndexOf('\\')) + 1)
    .toLowerCase();
  return base === ENV_EXAMPLE_BASENAME ? redactEnvTemplateContent(content) : content;
}

/**
 * 对抗 prompt 的「工程源码文件」区块（primary / challenger 两处共用同一口径）。
 * 旧实现两处各拼一遍 `f.content`（复制粘贴），任一处漏改就会把原文送出去。
 */
export function buildAdversarySourceBlock(
  sources: ReadonlyArray<{ relativePath: string; content: string }>,
): string {
  return sources
    .map((f) => `### 路径: ${f.relativePath}\n\`\`\`\n${sanitizeSourceForPrompt(f.relativePath, f.content)}\n\`\`\``)
    .join('\n\n');
}
