// F-10 / F-07 客户端回归：多设备令牌单次请求 + 设备凭据透传。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { request } from '../src/services/api-http';
import { listSessionsForTokens } from '../src/services/api-sessions';
import { createRoutine } from '../src/services/api-proactive';
import { patchTool } from '../src/services/api-tools';
import { rollbackPolicy } from '../src/services/api-policy';
import { clearDeviceTokens, saveDeviceToken } from '../src/lib/device-store';
import { useServerSessionStore } from '../src/stores/serverSessionStore';

function mockStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, String(value));
    },
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

function headerOf(init: RequestInit | undefined, name: string): string | undefined {
  const headers = init?.headers;
  if (!headers) return undefined;
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  const hit = Object.entries(headers as Record<string, string>).find(([k]) => k.toLowerCase() === name.toLowerCase());
  return hit?.[1];
}

beforeEach(() => {
  vi.stubGlobal('localStorage', mockStorage());
  clearDeviceTokens();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('F-10 多设备令牌单次请求', () => {
  it('listSessionsForTokens 只发 1 次 fetch，X-Device-Tokens 为去重 JSON 数组', async () => {
    const fetchMock = vi.fn(async (_url: string | URL, _init?: RequestInit) => jsonResponse({ items: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await listSessionsForTokens(['tA', 'tB', 'tA']);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/sessions?limit=100');
    const tokens = headerOf(fetchMock.mock.calls[0][1], 'X-Device-Tokens');
    expect(JSON.parse(tokens ?? '[]')).toEqual(['tA', 'tB']);
  });

  it('33 个令牌时 X-Device-Tokens 恰好 32 个（与服务端上限一致）', async () => {
    const fetchMock = vi.fn(async (_url: string | URL, _init?: RequestInit) => jsonResponse({ items: [] }));
    vi.stubGlobal('fetch', fetchMock);
    await request('/probe', { deviceTokens: Array.from({ length: 33 }, (_, i) => `t${i}`) });
    const tokens = JSON.parse(headerOf(fetchMock.mock.calls[0][1], 'X-Device-Tokens') ?? '[]');
    expect(tokens).toHaveLength(32);
    expect(tokens[0]).toBe('t0');
    expect(tokens[31]).toBe('t31');
  });

  it('空/全空串 deviceTokens 不发 X-Device-Tokens；显式小写同名头不被覆盖', async () => {
    const fetchMock = vi.fn(async (_url: string | URL, _init?: RequestInit) => jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await request('/probe', { deviceTokens: [] });
    await request('/probe', { deviceTokens: ['', ''] });
    await request('/probe', { deviceTokens: ['tA'], headers: { 'x-device-tokens': '["explicit"]' } });
    await request('/probe', { deviceToken: 'solo', headers: { 'x-device-token': 'explicit-solo' } });
    expect(headerOf(fetchMock.mock.calls[0][1], 'X-Device-Tokens')).toBeUndefined();
    expect(headerOf(fetchMock.mock.calls[1][1], 'X-Device-Tokens')).toBeUndefined();
    expect(headerOf(fetchMock.mock.calls[2][1], 'x-device-tokens')).toBe('["explicit"]');
    expect(headerOf(fetchMock.mock.calls[3][1], 'X-Device-Token')).toBe('explicit-solo');
    expect(headerOf(fetchMock.mock.calls[0][1], 'x-custom-none')).toBeUndefined();
  });

  it('>100 会话分页补齐（2 页合并去重）', async () => {
    const p1 = Array.from({ length: 100 }, (_, i) => ({ id: `s${i}`, updatedAt: i }));
    const p2 = Array.from({ length: 5 }, (_, i) => ({ id: `s${99 + i}`, updatedAt: 100 + i }));
    const fetchMock = vi.fn(async (url: string | URL) =>
      jsonResponse(String(url).includes('offset=100') ? { items: p2, total: 104, hasMore: false } : { items: p1, total: 104, hasMore: true }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await listSessionsForTokens(['tA']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toContain('offset=100');
    expect(res.items).toHaveLength(104);
  });

  it('headerOf 大小写不敏感', async () => {
    const fetchMock = vi.fn(async (_url: string | URL, _init?: RequestInit) => jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await request('/probe', { headers: { 'x-custom-token': 'v' } });
    expect(headerOf(fetchMock.mock.calls[0][1], 'X-Custom-Token')).toBe('v');
  });

  it('request 仅传 deviceToken 保持旧行为；传 deviceTokens 带 X-Device-Tokens', async () => {
    const fetchMock = vi.fn(async (_url: string | URL, _init?: RequestInit) => jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await request('/probe', { deviceToken: 'solo' });
    expect(headerOf(fetchMock.mock.calls[0][1], 'X-Device-Token')).toBe('solo');
    expect(headerOf(fetchMock.mock.calls[0][1], 'X-Device-Tokens')).toBeUndefined();

    await request('/probe', { deviceTokens: ['a', 'b', ''] });
    expect(headerOf(fetchMock.mock.calls[1][1], 'X-Device-Tokens')).toBe(JSON.stringify(['a', 'b']));
  });

  it('serverSessionStore.loadList 对 3 个已知令牌只调 1 次 /sessions 且按 updatedAt 降序', async () => {
    saveDeviceToken('tA', 's1');
    saveDeviceToken('tB', 's2');
    saveDeviceToken('tC', 's3');
    const items = [
      { id: 's2', title: 'B', updatedAt: 200 },
      { id: 's1', title: 'A', updatedAt: 300 },
      { id: 's3', title: 'C', updatedAt: 100 },
    ];
    const fetchMock = vi.fn(async (url: string | URL, _init?: RequestInit) => {
      if (String(url).startsWith('/api/v1/sessions?')) return jsonResponse({ items });
      return jsonResponse({ session: null, messages: [], toolCalls: [] });
    });
    vi.stubGlobal('fetch', fetchMock);

    await useServerSessionStore.getState().loadList();

    const listCalls = fetchMock.mock.calls.filter((c: unknown[]) => String(c[0]).startsWith('/api/v1/sessions?'));
    expect(listCalls).toHaveLength(1);
    const tokens = headerOf(listCalls[0][1] as RequestInit, 'X-Device-Tokens');
    expect(JSON.parse(tokens ?? '[]').sort()).toEqual(['tA', 'tB', 'tC']);
    expect(useServerSessionStore.getState().sessions.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
  });
});

describe('F-07 客户端设备令牌透传', () => {
  it('createRoutine / patchTool / rollbackPolicy 传 deviceToken 时带 X-Device-Token', async () => {
    const fetchMock = vi.fn(async (_url: string | URL, _init?: RequestInit) => jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await createRoutine({ title: 't', prompt: 'p', cron: '0 9 * * *' }, 'tok-routine');
    await patchTool('bash', false, 'tok-tool');
    await rollbackPolicy(2, 'tok-policy');

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(headerOf(fetchMock.mock.calls[0][1], 'X-Device-Token')).toBe('tok-routine');
    expect(headerOf(fetchMock.mock.calls[1][1], 'X-Device-Token')).toBe('tok-tool');
    expect(headerOf(fetchMock.mock.calls[2][1], 'X-Device-Token')).toBe('tok-policy');
  });
});
