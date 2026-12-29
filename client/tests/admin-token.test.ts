// 管理员令牌（方案 B）判据：store（sessionStorage + 内存兜底）与 request 层统一附加。

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ADMIN_TOKEN_HEADER,
  clearAdminToken,
  getAdminToken,
  setAdminToken,
} from '../src/services/admin-token';
import { get, request, send } from '../src/services/api-http';

const STORAGE_KEY = 'codelens.admin-token.v1';

afterEach(() => {
  clearAdminToken();
  vi.unstubAllGlobals();
  try {
    sessionStorage.clear();
  } catch {
    // 某些用例会故意让 storage 抛错，这里兜底。
  }
});

function noContentFetch(): ReturnType<typeof vi.fn> {
  return vi.fn(async () => new Response(null, { status: 204 }));
}

describe('admin-token store', () => {
  it('set 会 trim 并写入内存与 sessionStorage', () => {
    setAdminToken('  adm-1  ');
    expect(getAdminToken()).toBe('adm-1');
    expect(sessionStorage.getItem(STORAGE_KEY)).toBe('adm-1');
  });

  it('空串等价清除；clearAdminToken 清空内存与 storage', () => {
    setAdminToken('adm-2');
    setAdminToken('   ');
    expect(getAdminToken()).toBe('');
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();

    setAdminToken('adm-3');
    clearAdminToken();
    expect(getAdminToken()).toBe('');
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(ADMIN_TOKEN_HEADER).toBe('X-Codelens-Admin-Token');
  });

  it('内存为空时从 sessionStorage 回填（模拟同页刷新后模块重建）', () => {
    clearAdminToken();
    sessionStorage.setItem(STORAGE_KEY, 'restored-1');
    expect(getAdminToken()).toBe('restored-1');
  });

  it('storage 抛错时降级到内存且不抛异常', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get() {
        throw new Error('storage blocked');
      },
    });
    try {
      clearAdminToken();
      expect(() => setAdminToken('mem-1')).not.toThrow();
      expect(getAdminToken()).toBe('mem-1');
      expect(() => clearAdminToken()).not.toThrow();
      expect(getAdminToken()).toBe('');
    } finally {
      if (original) Object.defineProperty(window, 'sessionStorage', original);
    }
  });

  it('removeItem 抛错导致旧值残留在 storage 时，clear 后用空串覆盖，不得「复活」旧令牌', () => {
    const originalRemove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function patchedRemoveItem() {
      throw new Error('remove failed');
    };
    try {
      setAdminToken('old-token');
      expect(sessionStorage.getItem(STORAGE_KEY)).toBe('old-token');
      expect(() => clearAdminToken()).not.toThrow();
      expect(getAdminToken()).toBe('');
      expect(sessionStorage.getItem(STORAGE_KEY) ?? '').toBe('');
    } finally {
      Storage.prototype.removeItem = originalRemove;
    }
  });
});

describe('request 层统一附加管理员令牌', () => {
  it('setAdminToken 后 get 自动带 X-Codelens-Admin-Token，且 GET 仍省略 method', async () => {
    setAdminToken('adm-1');
    const fetchMock = noContentFetch();
    vi.stubGlobal('fetch', fetchMock);

    await get<void>('/x');
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>)[ADMIN_TOKEN_HEADER]).toBe('adm-1');
    expect(init).not.toHaveProperty('method');
  });

  it('清除后不带该 header，且 headers 仍为 undefined（保持既有形状）', async () => {
    setAdminToken('adm-1');
    clearAdminToken();
    const fetchMock = noContentFetch();
    vi.stubGlobal('fetch', fetchMock);

    await get<void>('/x');
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.headers).toBeUndefined();
    expect(init).not.toHaveProperty('method');
  });

  it('显式 adminToken 覆盖 store；传 null 本次不带', async () => {
    setAdminToken('adm-1');
    const fetchMock = noContentFetch();
    vi.stubGlobal('fetch', fetchMock);

    await request<void>('/x', { adminToken: 'opt-2' });
    const overridden = fetchMock.mock.calls[0][1] as RequestInit;
    expect((overridden.headers as Record<string, string>)[ADMIN_TOKEN_HEADER]).toBe('opt-2');

    await request<void>('/x', { adminToken: null });
    const skipped = fetchMock.mock.calls[1][1] as RequestInit;
    expect(skipped.headers).toBeUndefined();
  });

  it('send 自动带 store 中的令牌，同时保留 Content-Type', async () => {
    setAdminToken('adm-send');
    const fetchMock = noContentFetch();
    vi.stubGlobal('fetch', fetchMock);

    await send<void>('/y', { a: 1 });
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers[ADMIN_TOKEN_HEADER]).toBe('adm-send');
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('重试循环每次重读令牌：退避期间清除令牌后，下一次尝试不再携带旧令牌', async () => {
    setAdminToken('adm-stale');
    let call = 0;
    const fetchMock = vi.fn(async (_input: string | URL, _init?: RequestInit) => {
      call += 1;
      if (call === 1) {
        clearAdminToken(); // 模拟用户在退避等待期间清除令牌
        return new Response(JSON.stringify({ error: { code: 'UNAVAILABLE', message: '忙' } }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await request<void>('/retry-token', { retry: { max: 1, baseDelayMs: 0 } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = fetchMock.mock.calls[0][1] as RequestInit;
    const second = fetchMock.mock.calls[1][1] as RequestInit;
    expect((first.headers as Record<string, string>)[ADMIN_TOKEN_HEADER]).toBe('adm-stale');
    expect(second.headers).toBeUndefined();
  });

  it('自定义 headers 里已有不同大小写的同名令牌头时不会重复合并（后值覆盖旧值）', async () => {
    setAdminToken('adm-new');
    const fetchMock = noContentFetch();
    vi.stubGlobal('fetch', fetchMock);

    await request<void>('/dup', { headers: { 'x-codelens-admin-token': 'old-token' } });
    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    const matching = Object.keys(headers).filter((k) => k.toLowerCase() === ADMIN_TOKEN_HEADER.toLowerCase());
    expect(matching).toHaveLength(1);
    expect(headers[ADMIN_TOKEN_HEADER]).toBe('adm-new');
    expect(headers['x-codelens-admin-token']).toBeUndefined();
  });
});
