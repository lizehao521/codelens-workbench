/**
 * 判据 · 服务端脱敏清单单一来源（F-15）。
 *
 * 背景：error-handler / request-log / logger / mcp-manager 四处各自维护敏感正则，
 * 且 error-handler 的 SECRET_KEY_RE 未锚定 —— `promptTokens` / `totalTokens` /
 * `tokenCount` 这类合法指标键被整键丢弃。本判据钉死单一来源模块的语义：
 *   - 字段名：整名锚定 + 任意单词前缀（排除分页游标词头）+ 凭据后缀
 *     （myApiKey / upstreamApiKey / x-api-key 命中，pageToken / nextPageToken / promptTokens 不命中）；
 *   - 查询参数：整名锚定、不放宽前缀（pageToken / sessionId / limit 保留）；
 *   - 环境变量：词边界（MONKEY / KEYBOARD_LAYOUT / AUTHOR_NAME / XAUTHORITY 不误杀）；
 *   - 明文凭据掩码：Bearer / sk- / key=value 三形态；
 *   - 反证：把锚定改回未锚定，同一批正常指标键必须重新命中（证明钉死的就是锚定形态）。
 *
 * 运行：cd server && npx vitest run tests/redaction-patterns.test.ts
 */
import { describe, expect, it } from 'vitest';
import {
  CREDENTIAL_TEXT_PATTERNS,
  SENSITIVE_ENV_RE,
  SENSITIVE_FIELD_RE,
  SENSITIVE_QUERY_RE,
} from '../src/utils/redaction-patterns.js';
import { errorHandler } from '../src/middlewares/error-handler.js';
import { AppError, ErrorCode } from '../src/utils/errors.js';

function mask(text: string): string {
  let out = text;
  for (const [pattern, replacement] of CREDENTIAL_TEXT_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function fakeRes(): { statusCode: number; body: unknown; status(code: number): unknown; json(p: unknown): unknown } {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

describe('F-15 SENSITIVE_FIELD_RE：整名锚定 + 任意前缀（排除分页游标）+ 凭据后缀', () => {
  it('合法指标键不命中：promptTokens / totalTokens / tokenCount / pageToken / tokens', () => {
    for (const key of ['promptTokens', 'totalTokens', 'tokenCount', 'pageToken', 'tokens']) {
      expect(SENSITIVE_FIELD_RE.test(key), key).toBe(false);
    }
  });

  it('分页游标词头不命中：pageToken / nextPageToken / continuationToken / cursorToken', () => {
    for (const key of ['pageToken', 'nextPageToken', 'continuationToken', 'cursorToken']) {
      expect(SENSITIVE_FIELD_RE.test(key), key).toBe(false);
    }
  });

  it('普通业务字段名不误伤（整名锚定 + 后缀不放宽到任意词尾）', () => {
    const normal = [
      'proposalStatus', 'retryAfterMs', 'runId', 'sessionId', 'status', 'code', 'message',
      'count', 'path', 'file', 'line', 'reason', 'kind', 'type', 'limit', 'offset', 'total',
      'durationMs', 'requestId', 'detail', 'action', 'decision', 'provider', 'model', 'step',
      'index', 'rejected', 'files', 'errors', 'warnings',
    ];
    for (const key of normal) {
      expect(SENSITIVE_FIELD_RE.test(key), key).toBe(false);
    }
  });

  it('凭据名命中（分隔符变体全覆盖）', () => {
    const hits = [
      'apiKey', 'api_key', 'api-key', 'access_token', 'refresh_token', 'id_token',
      'client_secret', 'deviceToken', 'recoveryCode', 'private_key', 'authorization',
      'credential', 'signature', 'password', 'passwd', 'secret', 'token', 'auth', 'sig',
    ];
    for (const key of hits) {
      expect(SENSITIVE_FIELD_RE.test(key), key).toBe(true);
    }
  });

  it('驼峰前缀命中：myApiKey / clientSecret / accessToken / refreshToken / deviceToken', () => {
    for (const key of ['myApiKey', 'clientSecret', 'accessToken', 'refreshToken', 'deviceToken']) {
      expect(SENSITIVE_FIELD_RE.test(key), key).toBe(true);
    }
  });

  it('任意前缀 + 凭据后缀命中：upstreamApiKey / openaiApiKey / adminToken / x-api-key / secretKey', () => {
    const hits = [
      'upstreamApiKey', 'openaiApiKey', 'adminToken', 'bearerToken', 'sessionToken',
      'x-api-key', 'secretKey', 'botToken', 'passwordHash',
    ];
    for (const key of hits) {
      expect(SENSITIVE_FIELD_RE.test(key), key).toBe(true);
    }
  });

  it('驼峰前缀不误伤复数与分页游标：tokens / tokenCount / pageToken / promptTokens', () => {
    for (const key of ['tokens', 'tokenCount', 'pageToken', 'promptTokens']) {
      expect(SENSITIVE_FIELD_RE.test(key), key).toBe(false);
    }
  });

  it('反证：去掉首尾锚定后 promptTokens 会重新命中（证明钉死的正是锚定形态）', () => {
    expect(SENSITIVE_FIELD_RE.source.startsWith('^')).toBe(true);
    expect(SENSITIVE_FIELD_RE.source.endsWith('$')).toBe(true);
    const unanchored = new RegExp(SENSITIVE_FIELD_RE.source.replace(/^\^/, '').replace(/\$$/, ''), 'i');
    expect(unanchored.test('promptTokens')).toBe(true);
    expect(unanchored.test('totalTokens')).toBe(true);
    expect(SENSITIVE_FIELD_RE.test('promptTokens')).toBe(false);
  });

  it('反证：去掉分页游标排除式前缀后 pageToken 会被误命中（证明前缀排除不可省）', () => {
    const guard = '(?!(?:page|next|prev|continuation|cursor)[_-]?)';
    expect(SENSITIVE_FIELD_RE.source.includes(guard)).toBe(true);
    const unguarded = new RegExp(SENSITIVE_FIELD_RE.source.replace(guard, ''), 'i');
    expect(unguarded.test('pageToken')).toBe(true);
    expect(SENSITIVE_FIELD_RE.test('pageToken')).toBe(false);
  });
});

describe('F-15 SENSITIVE_QUERY_RE：查询参数整名锚定', () => {
  it('凭据参数名命中：token / deviceToken / recoveryCode / api-key / client_secret', () => {
    const hits = ['token', 'deviceToken', 'recoveryCode', 'api-key', 'client_secret', 'api_key', 'key', 'code', 'recovery'];
    for (const key of hits) {
      expect(SENSITIVE_QUERY_RE.test(key), key).toBe(true);
    }
  });

  it('正常参数不命中：pageToken / sessionId / limit', () => {
    for (const key of ['pageToken', 'sessionId', 'limit', 'promptTokens', 'myApiKey']) {
      expect(SENSITIVE_QUERY_RE.test(key), key).toBe(false);
    }
  });

  it('反证：去掉锚定后 pageToken 会被误脱敏（证明锚定是 pageToken 保留的唯一原因）', () => {
    expect(SENSITIVE_QUERY_RE.source.startsWith('^')).toBe(true);
    expect(SENSITIVE_QUERY_RE.source.endsWith('$')).toBe(true);
    const unanchored = new RegExp(SENSITIVE_QUERY_RE.source.replace(/^\^/, '').replace(/\$$/, ''), 'i');
    expect(unanchored.test('pageToken')).toBe(true);
  });
});

describe('F-15 SENSITIVE_ENV_RE：环境变量词边界', () => {
  it('机密键命中：API_KEY / TOKEN / xxx_SECRET / PASSWORD / AUTH_TOKEN', () => {
    for (const key of ['API_KEY', 'TOKEN', 'xxx_SECRET', 'PASSWORD', 'AUTH_TOKEN', 'MCP_API_KEY']) {
      expect(SENSITIVE_ENV_RE.test(key), key).toBe(true);
    }
  });

  it('仅含敏感子串的正常变量不命中：MONKEY / KEYBOARD_LAYOUT / AUTHOR_NAME / XAUTHORITY', () => {
    for (const key of ['MONKEY', 'KEYBOARD_LAYOUT', 'AUTHOR_NAME', 'XAUTHORITY', 'PATH', 'NODE_ENV']) {
      expect(SENSITIVE_ENV_RE.test(key), key).toBe(false);
    }
  });
});

describe('F-15 CREDENTIAL_TEXT_PATTERNS：明文凭据掩码', () => {
  it('Bearer 令牌 → Bearer ***', () => {
    expect(mask('sent Bearer abc.def upstream')).toBe('sent Bearer *** upstream');
  });

  it('sk- 密钥 → sk-***', () => {
    expect(mask('using sk-1234567890 now')).toBe('using sk-*** now');
  });

  it('key=value 形态 → 值置 ***，键名保留', () => {
    expect(mask('apiKey=secret')).toBe('apiKey=***');
    expect(mask('token=t2')).toBe('token=***');
  });

  it('普通消息不被触碰', () => {
    expect(mask('普通消息 ok promptTokens=12')).toBe('普通消息 ok promptTokens=12');
  });
});

describe('F-15 error-handler 行为修复：details 白名单化', () => {
  it('promptTokens / totalTokens 被保留，apiKey 仍被丢弃，标量数组保留且嵌套对象丢弃', () => {
    const res = fakeRes();
    const details = { promptTokens: 12, totalTokens: 30, apiKey: 'k', nested: { a: 1 }, ids: [1, 'a', { b: 2 }] };
    const err = new AppError(ErrorCode.VALIDATION_ERROR, 'bad', 422, details);
    errorHandler(err, {} as never, res as never, (() => {}) as never);
    const body = res.body as { error: { details?: Record<string, unknown> } };
    expect(res.statusCode).toBe(422);
    expect(body.error.details).toEqual({ promptTokens: 12, totalTokens: 30, ids: [1, 'a'] });
    expect(body.error.details?.apiKey).toBeUndefined();
  });
});
