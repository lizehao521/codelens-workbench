/**
 * F-15 跨端一致性判据：客户端脱敏字段清单（api-http.ts 镜像）≡ 服务端单一来源
 * （server/src/utils/redaction-patterns.ts 的 SENSITIVE_FIELD_RE）。
 *
 * 为什么需要：客户端独立构建、无跨包 alias，不能直接 import 服务端模块，只能在
 * api-http.ts 保留同语义镜像；本文件把「两端对同一批键名的判定一致」钉成可执行判据，
 * 任何一端单独改动导致 source / flags 漂移（例如服务端正则被改写）都会让本文件转红。
 *
 * 实现方式：读服务端源码文本，取出 SENSITIVE_FIELD_RE 声明之前的前置常量与它本身
 * （均为纯 JS 声明），用 `new Function` 还原成正则对象，再与客户端镜像逐键比对判定。
 *
 * 运行：
 *   cd client && npx tsc --noEmit
 *   cd client && npx vitest run tests/redaction-parity.test.ts
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SECRET_FIELD_RE, SECRET_TEXT_RE, redactSecrets } from '../src/services/api-http';

// ── 两端共用的键名样本 ─────────────────────────────────────────
/** 正例：两端都必须命中（本身即凭据）。 */
const POSITIVE_KEYS = [
  'apiKey',
  'api_key',
  'api-key',
  'access_token',
  'refresh_token',
  'id_token',
  'client_secret',
  'deviceToken',
  'recoveryCode',
  'private_key',
  'authorization',
  'credential',
  'signature',
  'password',
];

/** 驼峰前缀正例：调用方自命名的凭据名，两端都必须命中。 */
const CAMEL_PREFIX_KEYS = ['myApiKey', 'clientSecret', 'accessToken', 'refreshToken'];

/** 负例：统计指标 / 分页游标 / 普通业务字段，两端都不得命中。 */
const NEGATIVE_KEYS = ['promptTokens', 'totalTokens', 'tokenCount', 'pageToken', 'sessionId', 'limit'];

const ALL_KEYS = [...POSITIVE_KEYS, ...CAMEL_PREFIX_KEYS, ...NEGATIVE_KEYS];

// vmThreads 池下 import.meta.url 不是 file: scheme；按 cwd 兼容「cd client」与「仓库根目录」。
function findClientRoot(): string {
  const candidate = [resolve(process.cwd()), resolve(process.cwd(), 'client')].find((p) =>
    existsSync(resolve(p, 'src', 'services', 'api-http.ts')),
  );
  if (!candidate) throw new Error(`找不到 client 根目录（cwd=${process.cwd()}）`);
  return candidate;
}

function readServerSource(): string {
  const file = resolve(findClientRoot(), '..', 'server', 'src', 'utils', 'redaction-patterns.ts');
  if (!existsSync(file)) throw new Error(`找不到服务端单一来源：${file}`);
  return readFileSync(file, 'utf8');
}

/**
 * 从服务端源码还原 `SENSITIVE_FIELD_RE`：取该声明所在行之前的所有顶层 `const`
 * （纯 JS 声明，不含类型标注），用 `new Function` 求值。服务端若改成带类型标注的写法，
 * 本函数会直接抛错 → 判据转红。
 */
function loadServerFieldRe(source: string): RegExp {
  const marker = 'SENSITIVE_FIELD_RE = new RegExp(';
  const at = source.indexOf(marker);
  if (at < 0) throw new Error('服务端源码缺少 SENSITIVE_FIELD_RE 声明');
  const decls = [...source.slice(0, at).matchAll(/^(?:export\s+)?const\s+\w+\s*=/gm)];
  const start = decls.length > 0 ? (decls[0].index ?? -1) : -1;
  if (start < 0) throw new Error('服务端源码缺少 SENSITIVE_FIELD_RE 的前置常量声明');
  const end = source.indexOf('\n);', at);
  const body = source.slice(start, end < 0 ? source.length : end + 3).replace(/\bexport\s+/g, '');
  return new Function(`${body};\nreturn SENSITIVE_FIELD_RE;`)() as RegExp;
}

const serverSource = readServerSource();
const serverFieldRe = loadServerFieldRe(serverSource);

describe('F-15 跨端一致性：客户端镜像 ≡ 服务端 SENSITIVE_FIELD_RE', () => {
  it('1. 服务端单一来源导出了四个清单常量', () => {
    for (const name of [
      'SENSITIVE_FIELD_RE',
      'SENSITIVE_QUERY_RE',
      'CREDENTIAL_TEXT_PATTERNS',
      'SENSITIVE_ENV_RE',
    ]) {
      expect(serverSource, `服务端缺少导出 ${name}`).toContain(`export const ${name}`);
    }
  });

  it('2. 客户端镜像与服务端正则 source/flags 逐字一致（漂移即红）', () => {
    expect(SECRET_FIELD_RE.source).toBe(serverFieldRe.source);
    expect(SECRET_FIELD_RE.flags).toBe(serverFieldRe.flags);
  });

  it('3. 正例集：两端都命中（14 个键）', () => {
    for (const key of POSITIVE_KEYS) {
      expect(SECRET_FIELD_RE.test(key), `客户端应命中 ${key}`).toBe(true);
      expect(serverFieldRe.test(key), `服务端应命中 ${key}`).toBe(true);
    }
  });

  it('4. 负例集：两端都不命中（统计字段 / 分页游标 / 业务字段）', () => {
    for (const key of NEGATIVE_KEYS) {
      expect(SECRET_FIELD_RE.test(key), `客户端不得命中 ${key}`).toBe(false);
      expect(serverFieldRe.test(key), `服务端不得命中 ${key}`).toBe(false);
    }
  });

  it('5. 驼峰前缀正例：myApiKey / clientSecret / accessToken / refreshToken 两端都命中', () => {
    for (const key of CAMEL_PREFIX_KEYS) {
      expect(SECRET_FIELD_RE.test(key), `客户端应命中 ${key}`).toBe(true);
      expect(serverFieldRe.test(key), `服务端应命中 ${key}`).toBe(true);
    }
  });

  it('6. 逐键判定一致性：整批键名两端判定完全相同', () => {
    const clientVerdicts = ALL_KEYS.map((k) => SECRET_FIELD_RE.test(k));
    const serverVerdicts = ALL_KEYS.map((k) => serverFieldRe.test(k));
    expect(clientVerdicts).toEqual(serverVerdicts);
    const mismatched = ALL_KEYS.filter((k) => SECRET_FIELD_RE.test(k) !== serverFieldRe.test(k));
    expect(mismatched, `两端判定分歧：${mismatched.join(', ')}`).toEqual([]);
  });

  it('7. 反证：对 serverFieldRe 本体去锚定后 promptTokens 会重新命中（改回未锚定本判据必红）', () => {
    // 锚定判据：source 以 ^ 开头、以 $ 结尾（未锚定形态不含 $，会吞掉 promptTokens）。
    expect(serverFieldRe.source.startsWith('^')).toBe(true);
    expect(serverFieldRe.source.endsWith('$')).toBe(true);
    expect(serverFieldRe.test('promptTokens')).toBe(false);
    expect(SECRET_FIELD_RE.test('promptTokens')).toBe(false);
    // 变异对象是服务端正则本体（不是另写的本地正则），与服务端 redaction-patterns.test.ts 同构。
    const src = serverFieldRe.source;
    const unanchored = new RegExp(src.replace(/^\^/, '').replace(/\$$/, ''), serverFieldRe.flags);
    expect(unanchored.test('promptTokens')).toBe(true);
    expect(unanchored.test('totalTokens')).toBe(true);
    // 同一批键名上变异体与原正则产生分歧，证明「锚定」正是本判据钉死的东西。
    const drift = ALL_KEYS.filter((k) => unanchored.test(k) !== serverFieldRe.test(k));
    expect(drift).toContain('promptTokens');
  });

  it('8. 客户端 redactSecrets：命中字段置占位，负例字段原样保留', () => {
    const input: Record<string, unknown> = {};
    for (const key of [...POSITIVE_KEYS, ...NEGATIVE_KEYS]) input[key] = `raw-${key}`;
    const out = redactSecrets(input) as Record<string, unknown>;
    for (const key of POSITIVE_KEYS) expect(out[key], `${key} 应脱敏`).toBe('***REDACTED***');
    for (const key of NEGATIVE_KEYS) expect(out[key], `${key} 不应被误杀`).toBe(`raw-${key}`);
  });

  it('9. 客户端 redactSecrets：对象/数组递归与字符串掩码行为不变', () => {
    const out = redactSecrets({
      apiKey: { value: 'nested-raw' },
      list: [{ password: 'p-1' }, { totalTokens: 9 }],
      note: 'apiKey=sk-raw token: "abc"',
    }) as Record<string, unknown>;
    expect(out.apiKey).toBe('***REDACTED***');
    expect(out.list).toEqual([{ password: '***REDACTED***' }, { totalTokens: 9 }]);
    expect(String(out.note)).toContain('***REDACTED***');
    expect(String(out.note)).not.toContain('sk-raw');
  });

  it('10. 文本侧 key=value 掩码：服务端 CREDENTIAL_TEXT_PATTERNS 的键名集合客户端全部覆盖', () => {
    const samples = ['apiKey', 'access_token', 'refresh_token', 'token', 'secret', 'password', 'authorization'];
    for (const key of samples) {
      const masked = `err ${key}=raw-1`.replace(SECRET_TEXT_RE, '$1***REDACTED***');
      expect(masked, `客户端文本掩码应覆盖 ${key}`).toContain('***REDACTED***');
      expect(masked).not.toContain('raw-1');
    }
    // 服务端文本清单确实声明了上述键名（静态存在性，避免只测客户端自说自话）。
    expect(serverSource).toMatch(/CREDENTIAL_TEXT_PATTERNS/);
    expect(serverSource).toMatch(/api\[_-\]\?key/);
  });

  it('11. 文本侧裸形态对齐：Bearer / sk- 客户端掩码；pageToken 因词边界不被误掩', () => {
    const bearer = String(redactSecrets('sent Bearer abc.def upstream'));
    expect(bearer).toBe('sent Bearer ***REDACTED*** upstream');
    expect(bearer).not.toContain('abc.def');
    const sk = String(redactSecrets('using sk-1234567890 now'));
    expect(sk).toBe('using sk-***REDACTED*** now');
    expect(sk).not.toContain('1234567890');
    // 服务端文本清单同样声明了这两种裸形态（静态存在性）。
    expect(serverSource).toMatch(/\\b\(Bearer\)/);
    expect(serverSource).toMatch(/sk-\[A-Za-z0-9_-\]\{8,\}/);
    // 词边界：pageToken 里的 token 不是独立键名，服务端保留 → 客户端也不得误掩。
    expect(String(redactSecrets('pageToken=pg-1'))).toBe('pageToken=pg-1');
    // 键名带前缀时 `\btoken\b` 不成立，但 access_token / refresh_token 是独立分支，仍须命中。
    expect(String(redactSecrets('access_token=a-1'))).toBe('access_token=***REDACTED***');
  });

  it('12. 已知差集（设计选择）：占位符不同；passwd/credential/private_key 为客户端更严超集', () => {
    // 占位符：客户端 `***REDACTED***` vs 服务端 `***` —— 仅文案差异，不是缺陷。
    expect(String(redactSecrets('password=raw-1'))).toBe('password=***REDACTED***');
    // 客户端多掩的 3 个键名：更严（不泄露），保留以免回退既有护栏（api-http-guard 断言 private_key=）。
    for (const key of ['passwd', 'credential', 'private_key']) {
      const masked = `err ${key}=raw-1`.replace(SECRET_TEXT_RE, '$1***REDACTED***');
      expect(masked, `客户端更严键名 ${key}`).not.toContain('raw-1');
    }
  });
});
