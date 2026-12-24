/**
 * 判据 · 请求日志脱敏清单补齐（R17-C3）。
 *
 * 背景：`request-log.ts:9` 的 `SENSITIVE_QUERY` 精确整名锚定，注释自述「清单要先于参数
 * 出现，避免第一个带 auth 的路由直接漏明文」—— 但 `access_token` / `refresh_token` /
 * `id_token` / `client_secret` / `api-key`（连字符形态）五个最常见凭据名**都不命中**
 * （同目录 `error-handler.ts:17` 的 `api[_-]?key` 与 `redirect-headers` 早已覆盖连字符形态）。
 *
 * 覆盖：
 *   1. 五个缺口名必须脱敏（修前红：原样留在日志里）；
 *   2. 既有形态不回归（api_key / apiKey / token / deviceToken / recoveryCode）；
 *   3. 负例：非凭据参数（pageToken / sessionId / limit）不误脱敏 —— 证明「仍整名锚定，
 *      没有放宽成裸 *-key 通配」。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/request-log-redact-hardening.test.ts
 */
import { describe, expect, it } from 'vitest';
import { redactUrl } from '../src/middlewares/request-log.js';

describe('R17-C3 请求日志脱敏（OAuth / 连字符凭据名）', () => {
  it('access_token / refresh_token / id_token / client_secret / api-key 都必须脱敏', () => {
    const out = redactUrl(
      '/api/v1/x?access_token=at1&refresh_token=rt2&id_token=it3&client_secret=cs4&api-key=ak5',
    );
    expect(out).toContain('access_token=***');
    expect(out).toContain('refresh_token=***');
    expect(out).toContain('id_token=***');
    expect(out).toContain('client_secret=***');
    expect(out).toContain('api-key=***');
    for (const secret of ['at1', 'rt2', 'it3', 'cs4', 'ak5']) {
      expect(out).not.toContain(secret);
    }
  });

  it('既有形态不回归：api_key / apiKey / token / deviceToken / recoveryCode 仍脱敏', () => {
    const out = redactUrl('/api/x?api_key=k1&apiKey=k2&token=k3&deviceToken=k4&recoveryCode=k5');
    expect(out).toContain('api_key=***');
    expect(out).toContain('apiKey=***');
    expect(out).toContain('token=***');
    expect(out).toContain('deviceToken=***');
    expect(out).toContain('recoveryCode=***');
    for (const secret of ['k1', 'k2', 'k3', 'k4', 'k5']) {
      expect(out).not.toContain(secret);
    }
  });

  it('负例：pageToken / sessionId / limit 不误脱敏（仍整名锚定，未放宽成裸 *-key 通配）', () => {
    const url = '/api/v1/runs?pageToken=abc&sessionId=s1&limit=20';
    expect(redactUrl(url)).toBe(url);
  });
});
