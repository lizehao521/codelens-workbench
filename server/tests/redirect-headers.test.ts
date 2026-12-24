/**
 * 判据 · 跨源重定向的凭据剥离（`utils/redirect-headers.ts`）。
 *
 * 该函数是 `http.request` 跟随重定向时「不把调用方凭据交给新主机」的唯一防线：
 * 出站头是 VERBATIM 直传，对方只要回一个 302 就能收到 Authorization/Cookie/X-Api-Key。
 * 此前 tests/ 下 **0 命中**（文件尾自认「用例目前不在 tests/ 里」）。
 */
import { describe, expect, it } from 'vitest';
import {
  CROSS_ORIGIN_CREDENTIAL_HEADERS,
  isSameOrigin,
  stripCrossOriginCredentials,
} from '../src/utils/redirect-headers.js';

const from = new URL('https://a.example/start');
const cross = new URL('https://b.example/next');

describe('redirect-headers · 跨源必须剥凭据', () => {
  it('枚举表里的凭据头全部剥掉，普通头保留', () => {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'text/plain',
      'X-Trace-Id': 'abc',
    };
    for (const name of CROSS_ORIGIN_CREDENTIAL_HEADERS) headers[name] = 'secret-value';
    const out = stripCrossOriginCredentials(headers, from, cross);
    expect(out).toEqual({ Accept: 'application/json', 'Content-Type': 'text/plain', 'X-Trace-Id': 'abc' });
    for (const name of CROSS_ORIGIN_CREDENTIAL_HEADERS) expect(out[name]).toBeUndefined();
  });

  it('头名大小写不敏感（Authorization / AUTHORIZATION / Cookie 都要剥）', () => {
    const out = stripCrossOriginCredentials(
      { Authorization: 'Bearer x', COOKIE: 'sid=1', 'X-API-KEY': 'k' },
      from,
      cross,
    );
    expect(out).toEqual({});
  });

  it('模式兜底：云厂商/自定义凭据头（x-goog-api-key / x-amz-security-token / *-secret）也要剥', () => {
    const out = stripCrossOriginCredentials(
      {
        'x-goog-api-key': 'g',
        'x-amz-security-token': 's',
        'my-app-secret': 'v',
        'x-custom-authorization': 'z',
        'x-request-signature': 'sig',
      },
      from,
      cross,
    );
    expect(out).toEqual({});
  });

  it('不误伤同前缀普通词（tokenizer / x-tokenizer / max-tokens）', () => {
    const out = stripCrossOriginCredentials(
      { 'x-tokenizer': 'cl100k', 'max-tokens': '10', 'x-tokenizer-version': '2' },
      from,
      cross,
    );
    expect(out).toEqual({ 'x-tokenizer': 'cl100k', 'max-tokens': '10', 'x-tokenizer-version': '2' });
  });

  it('协议变化也算跨源（http → https 同样剥）', () => {
    const out = stripCrossOriginCredentials(
      { Authorization: 'Bearer x', Accept: '*/*' },
      new URL('http://a.example/x'),
      new URL('https://a.example/x'),
    );
    expect(out).toEqual({ Accept: '*/*' });
  });

  it('端口变化算跨源（https://a:443 → https://a:8443）', () => {
    const out = stripCrossOriginCredentials(
      { Authorization: 'Bearer x' },
      new URL('https://a.example/x'),
      new URL('https://a.example:8443/x'),
    );
    expect(out).toEqual({});
  });
});

describe('redirect-headers · 同源必须保留', () => {
  it('默认端口归一后同源：https://a.example 与 https://a.example:443 同源', () => {
    expect(isSameOrigin(new URL('https://a.example/x'), new URL('https://a.example:443/y'))).toBe(true);
    const out = stripCrossOriginCredentials(
      { Authorization: 'Bearer x', Cookie: 'sid=1' },
      new URL('https://a.example/x'),
      new URL('https://a.example:443/y'),
    );
    expect(out).toEqual({ Authorization: 'Bearer x', Cookie: 'sid=1' });
  });

  it('同源返回新对象且入参不被改动（避免调用方原地 mutate 串到上一跳）', () => {
    const input = { Authorization: 'Bearer x' };
    const out = stripCrossOriginCredentials(input, from, new URL('https://a.example/other'));
    expect(out).not.toBe(input);
    expect(input).toEqual({ Authorization: 'Bearer x' });
  });

  it('跨源同样返回新对象，且不改写入参', () => {
    const input = { Authorization: 'Bearer x', Accept: '*/*' };
    const out = stripCrossOriginCredentials(input, from, cross);
    expect(out).not.toBe(input);
    expect(input).toEqual({ Authorization: 'Bearer x', Accept: '*/*' });
  });

  it('isSameOrigin：scheme / host / port 三者任一不同即跨源', () => {
    expect(isSameOrigin(new URL('https://a.example/'), new URL('https://a.example/'))).toBe(true);
    expect(isSameOrigin(new URL('https://a.example/'), new URL('http://a.example/'))).toBe(false);
    expect(isSameOrigin(new URL('https://a.example/'), new URL('https://b.example/'))).toBe(false);
    expect(isSameOrigin(new URL('https://a.example/'), new URL('https://a.example:8443/'))).toBe(false);
    // hostname 大小写：URL 解析已归一为小写，两种写法同源。
    expect(isSameOrigin(new URL('https://A.Example/'), new URL('https://a.example/'))).toBe(true);
  });
});

describe('redirect-headers · 云厂商裸 *-key 凭据头（R16-C2 / P-02，显式登记而非通配）', () => {
  it('ocp-apim-subscription-key / x-subscription-key / x-functions-key 跨源必须剥', () => {
    const out = stripCrossOriginCredentials(
      {
        'ocp-apim-subscription-key': 'apim-key',
        'x-subscription-key': 'sub-key',
        'x-functions-key': 'fn-key',
        Accept: '*/*',
      },
      from,
      cross,
    );
    expect(out).toEqual({ Accept: '*/*' });
  });

  it('这三头在枚举表里（登记式覆盖，不靠模式）', () => {
    expect(CROSS_ORIGIN_CREDENTIAL_HEADERS).toEqual(
      expect.arrayContaining(['ocp-apim-subscription-key', 'x-subscription-key', 'x-functions-key']),
    );
  });

  it('同源：这三头照常保留', () => {
    const out = stripCrossOriginCredentials(
      { 'x-subscription-key': 'sub-key', 'x-functions-key': 'fn-key' },
      from,
      new URL('https://a.example/next'),
    );
    expect(out).toEqual({ 'x-subscription-key': 'sub-key', 'x-functions-key': 'fn-key' });
  });

  it('不把裸 *-key 放宽成通配：普通 key 类头必须保留（cache-key / idempotency-key / x-cache-key / x-vendor-key）', () => {
    const headers: Record<string, string> = {
      'cache-key': '1',
      'idempotency-key': '2',
      'x-cache-key': '3',
      'x-vendor-key': '4',
    };
    const out = stripCrossOriginCredentials(headers, from, cross);
    expect(out).toEqual(headers);
  });
});
