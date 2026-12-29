// 批次 1.5 调用点迁移：回归被迁移端点经统一网络层（get/send/request）发出的请求形态与错误契约。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ApiError } from '../src/services/api-http';
import { getSessionDetail, listSessions } from '../src/services/api-sessions';
import { getRsiOverview } from '../src/services/api-rsi';
import { useModelMarket } from '../src/hooks/useModelMarket';
import { SandboxGrantBar } from '../src/components/product/SandboxGrantBar';
import { useRunStore } from '../src/stores/runStore';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('api-sessions 经 get 发出（URL / query 编码 / X-Device-Token）', () => {
  it('listSessions 拼 /sessions + limit + 编码后的 project，并带设备令牌', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ sessions: [], total: 0 }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const out = await listSessions('tok-1', 'proj/a b');
    expect(out).toEqual({ sessions: [], total: 0 });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const parsed = new URL(url, 'http://localhost');
    expect(parsed.pathname).toBe('/api/v1/sessions');
    expect(parsed.searchParams.get('limit')).toBe('100');
    expect(parsed.searchParams.get('project')).toBe('proj/a b');
    expect(url).toContain('project=proj%2Fa'); // 斜杠必须编码，不能原样进 query
    expect(url).not.toContain(' ');
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.headers).toMatchObject({ 'X-Device-Token': 'tok-1' });
  });

  it('getSessionDetail 对 sessionId 编码并带设备令牌', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ session: { id: 's/1' } }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await getSessionDetail('s/1', 'tok-2');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/sessions/s%2F1');
    expect(init.headers).toMatchObject({ 'X-Device-Token': 'tok-2' });
  });
});

describe('api-rsi 网络失败与错误映射契约', () => {
  it('fetch 抛 TypeError → ApiError(BACKEND_UNREACHABLE) 且文案含「无法连接后端服务」、不重试', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    vi.stubGlobal('fetch', fetchMock);
    const err = await getRsiOverview('s1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe('BACKEND_UNREACHABLE');
    expect((err as ApiError).status).toBe(0);
    expect((err as ApiError).message).toContain('无法连接后端服务');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const firstCall = (fetchMock.mock.calls as unknown as Array<[string, RequestInit]>)[0];
    expect(firstCall[0]).toBe('/api/v1/rsi/overview?session=s1');
    expect(firstCall[1].method ?? 'GET').toBe('GET');
  });

  it('404 仍映射 SESSION_NOT_FOUND；坏 JSON 仍映射 BAD_RESPONSE', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ error: { code: 'SESSION_NOT_FOUND', message: '会话不存在或已被删除' } }),
      { status: 404 },
    )));
    const notFound = await getRsiOverview('gone').catch((e: unknown) => e);
    expect((notFound as ApiError).code).toBe('SESSION_NOT_FOUND');
    expect((notFound as ApiError).status).toBe(404);
    expect((notFound as ApiError).message).toBe('会话不存在或已被删除，无法读取 RSI 读数。');

    vi.stubGlobal('fetch', vi.fn(async () => new Response('not-json', { status: 200 })));
    const bad = await getRsiOverview('s1').catch((e: unknown) => e);
    expect((bad as ApiError).code).toBe('BAD_RESPONSE');
  });
});

describe('useModelMarket 同步状态迁移点失败静默', () => {
  it('GET /providers/sync-status 非 2xx 时不抛错、syncStatus 保持 null', async () => {
    const holder: { current: ReturnType<typeof useModelMarket> | null } = { current: null };
    function Probe(): null {
      holder.current = useModelMarket();
      return null;
    }
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'nope' } }), { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      await act(async () => {
        root.render(createElement(Probe));
      });
      await act(async () => {
        await holder.current?.refreshSyncStatus();
      });
      expect(fetchMock).toHaveBeenCalledWith('/api/v1/providers/sync-status', expect.anything());
      const after = holder.current as unknown as { syncStatus: unknown; syncLoading: boolean };
      expect(after.syncStatus).toBeNull();
      expect(after.syncLoading).toBe(false);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});

describe('SandboxGrantBar 经 send 发授权决策', () => {
  it('POST /sandbox-grants/:id/decision，body={ allow }，成功清空 pendingGrant', async () => {
    useRunStore.getState().setPendingGrant({
      requestId: 'req/1',
      dir: '/tmp/out',
      sensitive: false,
      reason: 'out-of-workspace',
      expiresAt: 0,
    });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, decision: 'allow' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(SandboxGrantBar));
      });
      const allowBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === '允许该目录');
      expect(allowBtn).toBeTruthy();
      await act(async () => {
        allowBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe('/api/v1/sandbox-grants/req%2F1/decision');
      expect(init.method).toBe('POST');
      expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' });
      expect(JSON.parse(String(init.body))).toEqual({ allow: true });
      expect(useRunStore.getState().pendingGrant).toBeNull();
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
      useRunStore.getState().setPendingGrant(null);
    }
  });
});
