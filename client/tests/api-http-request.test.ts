// 统一网络层内核：request 的重试策略 / 错误归一 / 超时 / 离线快失败，以及 get/send 兼容回归。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, NetworkError, get, request, send } from '../src/services/api-http';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function errResponse(status: number, code: string, message: string): Response {
  return jsonResponse({ error: { code, message } }, status);
}

/** 断言 Promise reject 并返回错误对象（保留类型供后续断言）。 */
async function rejection(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('预期请求失败，但 Promise 已 resolve');
}

describe('request 重试策略（仅幂等方法默认重试）', () => {
  it('(a) GET 连续 2 次 503 后第 3 次 200 → resolve，fetch 被调 3 次', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(errResponse(503, 'UNAVAILABLE', '忙'))
      .mockResolvedValueOnce(errResponse(503, 'UNAVAILABLE', '忙'))
      .mockResolvedValueOnce(jsonResponse({ ok: true, n: 3 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(request('/flaky', { retry: { baseDelayMs: 0 } })).resolves.toEqual({ ok: true, n: 3 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('(b) GET 持续 500 → 重试耗尽后 reject 为 ApiError(status=500)，fetch 调用数 = 1+max', async () => {
    const fetchMock = vi.fn(async () => errResponse(500, 'BOOM', '炸了'));
    vi.stubGlobal('fetch', fetchMock);

    const err = await rejection(request('/boom', { retry: { max: 2, baseDelayMs: 0 } }));
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(500);
    expect((err as ApiError).code).toBe('BOOM');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('(c) GET 404 → 不重试，fetch 只调 1 次', async () => {
    const fetchMock = vi.fn(async () => errResponse(404, 'NOT_FOUND', '没有'));
    vi.stubGlobal('fetch', fetchMock);

    const err = await rejection(request('/missing', { retry: { baseDelayMs: 0 } }));
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('(d1) POST 遇 503 默认只调 1 次（不重试，防重复副作用）', async () => {
    const fetchMock = vi.fn(async () => errResponse(503, 'UNAVAILABLE', '忙'));
    vi.stubGlobal('fetch', fetchMock);

    const err = await rejection(request('/orders', { method: 'POST', body: { a: 1 } }));
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('(d2) POST 遇 fetch 抛 TypeError 默认只调 1 次（不重试）', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    vi.stubGlobal('fetch', fetchMock);

    const err = await rejection(request('/orders', { method: 'POST', body: { a: 1 } }));
    expect(err).toBeInstanceOf(NetworkError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('POST 显式传 retry 时才按其配置重试', async () => {
    const fetchMock = vi.fn(async () => errResponse(503, 'UNAVAILABLE', '忙'));
    vi.stubGlobal('fetch', fetchMock);

    const err = await rejection(request('/orders', { method: 'POST', body: {}, retry: { max: 1, baseDelayMs: 0 } }));
    expect(err).toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('写方法只传 retry.baseDelayMs 不传 max → 仍不重试（不能退回 2 次）', async () => {
    const fetchMock = vi.fn(async () => errResponse(503, 'UNAVAILABLE', '忙'));
    vi.stubGlobal('fetch', fetchMock);

    const err = await rejection(request('/orders', { method: 'POST', body: { a: 1 }, retry: { baseDelayMs: 0 } }));
    expect(err).toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('GET 429 默认重试；401 不重试；HEAD 默认重试；GET retry.max=0 不重试', async () => {
    const fetch429 = vi.fn()
      .mockResolvedValueOnce(errResponse(429, 'RATE_LIMITED', '慢点'))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetch429);
    await expect(request('/limited', { retry: { baseDelayMs: 0 } })).resolves.toEqual({ ok: true });
    expect(fetch429).toHaveBeenCalledTimes(2);

    const fetch401 = vi.fn(async () => errResponse(401, 'UNAUTHORIZED', '没登录'));
    vi.stubGlobal('fetch', fetch401);
    const err401 = await rejection(request('/me'));
    expect((err401 as ApiError).status).toBe(401);
    expect(fetch401).toHaveBeenCalledTimes(1);

    const fetchHead = vi.fn()
      .mockResolvedValueOnce(errResponse(502, 'BAD_GATEWAY', '网关'))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchHead);
    await expect(request<void>('/ping', { method: 'HEAD', retry: { baseDelayMs: 0 } })).resolves.toBeUndefined();
    expect(fetchHead).toHaveBeenCalledTimes(2);

    const fetchNoRetry = vi.fn(async () => errResponse(503, 'UNAVAILABLE', '忙'));
    vi.stubGlobal('fetch', fetchNoRetry);
    await rejection(request('/once', { retry: { max: 0, baseDelayMs: 0 } }));
    expect(fetchNoRetry).toHaveBeenCalledTimes(1);
  });
});

describe('请求错误归一（NetworkError）', () => {
  it('(e) GET 遇 TypeError(Failed to fetch) → NetworkError(NETWORK_ERROR)，文案含「无法连接后端服务」', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    vi.stubGlobal('fetch', fetchMock);

    const err = await rejection(request('/down', { retry: { baseDelayMs: 0 } }));
    expect(err).toBeInstanceOf(NetworkError);
    expect((err as NetworkError).name).toBe('NetworkError');
    expect((err as NetworkError).code).toBe('NETWORK_ERROR');
    expect((err as NetworkError).retryable).toBe(true);
    expect((err as NetworkError).message).toContain('无法连接后端服务');
    expect((err as NetworkError).message).toContain('Failed to fetch');
    // 幂等方法网络错误默认重试 2 次
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('(f) 超时（timeoutMs: 20 + 永不 resolve 的 fetch 桩）→ NetworkError(NETWORK_TIMEOUT)', async () => {
    vi.stubGlobal('fetch', vi.fn((_input: string | URL, init?: RequestInit) =>
      new Promise((_res, rej) => {
        init?.signal?.addEventListener('abort', () => rej(new DOMException('timed out', 'TimeoutError')));
      })));

    const err = await rejection(request('/slow', { timeoutMs: 20, retry: { max: 0 } }));
    expect(err).toBeInstanceOf(NetworkError);
    expect((err as NetworkError).code).toBe('NETWORK_TIMEOUT');
    expect((err as NetworkError).message).toContain('请求超时');
    expect((err as NetworkError).retryable).toBe(true);
    expect((err as NetworkError).cause).toBeInstanceOf(DOMException);
  });

  it('(f2) 默认策略下超时不重试：GET 超时 fetch 仅调 1 次（守住单次 60s 上限）', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn((_input: string | URL, init?: RequestInit) => {
      calls += 1;
      return new Promise((_res, rej) => {
        init?.signal?.addEventListener('abort', () => rej(new DOMException('timed out', 'TimeoutError')));
      });
    }));

    const err = await rejection(request('/slow-default', { timeoutMs: 20 }));
    expect(err).toBeInstanceOf(NetworkError);
    expect((err as NetworkError).code).toBe('NETWORK_TIMEOUT');
    expect(calls).toBe(1);
  });

  it('(f3) 显式 retry 时允许重试超时（按调用方配置）', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn((_input: string | URL, init?: RequestInit) => {
      calls += 1;
      return new Promise((_res, rej) => {
        init?.signal?.addEventListener('abort', () => rej(new DOMException('timed out', 'TimeoutError')));
      });
    }));

    const err = await rejection(request('/slow-explicit', { timeoutMs: 10, retry: { max: 1, baseDelayMs: 0 } }));
    expect((err as NetworkError).code).toBe('NETWORK_TIMEOUT');
    expect(calls).toBe(2);
  });

  it('离线时 GET 直接抛 NetworkError 且不发 fetch', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    const err = await rejection(request('/anything'));
    expect(err).toBeInstanceOf(NetworkError);
    expect((err as NetworkError).code).toBe('NETWORK_ERROR');
    expect((err as NetworkError).message).toContain('当前离线');
    expect((err as NetworkError).message).toContain('无法连接后端服务');
    expect((err as NetworkError).retryable).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('HTTP 层错误仍是 ApiError，不被转成 NetworkError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => errResponse(422, 'VALIDATION', '参数错误')));
    const err = await rejection(request('/bad', { retry: { baseDelayMs: 0 } }));
    expect(err).toBeInstanceOf(ApiError);
    expect(err).not.toBeInstanceOf(NetworkError);
    expect((err as ApiError).code).toBe('VALIDATION');
  });
});

describe('get / send 兼容回归', () => {
  it('(g) send(path, body, "POST") 带 Content-Type: application/json 且 204 → undefined', async () => {
    let sawInit: RequestInit | undefined;
    const fetchMock = vi.fn(async (_input: string | URL, init?: RequestInit) => {
      sawInit = init;
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const out = await send<void>('/sessions/s-1/clear', { force: true }, 'POST');
    expect(out).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/sessions/s-1/clear');
    expect(sawInit?.method).toBe('POST');
    expect(sawInit?.body).toBe(JSON.stringify({ force: true }));
    expect((sawInit?.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(sawInit?.signal).toBeInstanceOf(AbortSignal);
  });

  it('get 仍带 X-Device-Token（空串不发）、解析 JSON、204 → undefined', async () => {
    const seen: Array<Record<string, string> | undefined> = [];
    const fetchMock = vi.fn(async (_input: string | URL, init?: RequestInit) => {
      seen.push(init?.headers as Record<string, string> | undefined);
      // GET 省略 method 字段（fetch 默认），与旧 get() 的 init 形状一致
      return seen.length === 1 ? jsonResponse({ v: 1 }) : new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(get<{ v: number }>('/a', { deviceToken: 'tok-1' })).resolves.toEqual({ v: 1 });
    expect(seen[0]).toEqual({ 'X-Device-Token': 'tok-1' });
    await expect(get<void>('/b', { deviceToken: '' })).resolves.toBeUndefined();
    expect(seen[1]).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/a');
    expect(fetchMock.mock.calls[0][1]).not.toHaveProperty('method');
    expect(fetchMock.mock.calls[1][1]).not.toHaveProperty('method');
  });

  it('send 请求体缺省时不写 body、仍带 Content-Type；send 默认不重试 POST', async () => {
    const fetchMock = vi.fn(async (_input: string | URL, _init?: RequestInit) => errResponse(503, 'UNAVAILABLE', '忙'));
    vi.stubGlobal('fetch', fetchMock);

    const err = await rejection(send('/run', undefined, 'POST'));
    expect(err).toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.body).toBeUndefined();
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });
});
