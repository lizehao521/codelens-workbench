// 批次 0.2：停止运行链路 —— /agent/abort 必须携带会话归属的设备令牌。
// 服务端 AgentController.abort 先做 assertSessionOwnership（sessions.controller 给每个 UI 会话
// 绑定 device_token_hash），不带 X-Device-Token 的 abort 恒 403，服务端 run 停不下来。
// 本文件覆盖：令牌透传到请求头 / 无令牌与空串时不伪造头 / 403 不吞错 /
// 工作台 handleStop 接线（本地先收尾、成功时安静、失败时提示）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { abortAgentRun } from '../src/services/api-agent';
import { ApiError } from '../src/services/api-http';
import { AgentWorkbench } from '../src/components/product/AgentWorkbench';
import { saveDeviceToken } from '../src/lib/device-store';
import { useApprovalStore } from '../src/stores/approvalStore';
import { useServerSessionStore } from '../src/stores/serverSessionStore';
import { useRunStore } from '../src/stores/runStore';
import { useUiStore } from '../src/stores/uiStore';
import type { ApprovalVM } from '../src/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

interface CapturedCall {
  url: string;
  init: RequestInit | undefined;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** 读响应体时才回调 onRead 的 JSON 替身：用来确定性地等待请求真正走完（不靠 sleep/计时器）。 */
function jsonResponseOnRead(body: unknown, onRead: () => void, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => {
      onRead();
      return JSON.stringify(body);
    },
  } as unknown as Response;
}

function captureFetch(respond: (url: string) => Response): CapturedCall[] {
  const calls: CapturedCall[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return respond(url);
  }));
  return calls;
}

function headerOf(call: CapturedCall | undefined, name: string): string | undefined {
  const headers = (call?.init?.headers ?? {}) as Record<string, string>;
  const hit = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  return hit ? headers[hit] : undefined;
}

/** 解析请求体为对象再比较，不绑定 JSON.stringify 的键序/空白等序列化细节。 */
function parsedBody(call: CapturedCall | undefined): unknown {
  const raw = call?.init?.body;
  if (typeof raw !== 'string') throw new Error(`请求体应为 JSON 字符串，实际为 ${typeof raw}`);
  return JSON.parse(raw);
}

function pendingApproval(callId: string): ApprovalVM {
  return {
    approvalId: `ap-${callId}`,
    callId,
    token: 'tok-1',
    name: 'fs.write',
    arguments: {},
    risk: 'high',
    approvalMode: 'hard',
    reason: '写文件需要确认',
    expiresAt: Date.now() + 60_000,
    mismatchCount: 0,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('abortAgentRun 设备令牌透传', () => {
  it('带令牌：POST /api/v1/agent/abort，body 只含 sessionId，头含 X-Device-Token', async () => {
    const calls = captureFetch(() => jsonResponse({ ok: true, aborted: true }));
    await expect(abortAgentRun('s1', 'dt_x')).resolves.toEqual({ ok: true, aborted: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/\/api\/v1\/agent\/abort$/);
    expect(calls[0].init?.method).toBe('POST');
    expect(parsedBody(calls[0])).toEqual({ sessionId: 's1' });
    expect(headerOf(calls[0], 'X-Device-Token')).toBe('dt_x');
  });

  it('省略令牌、null 或空串：不携带 X-Device-Token 头（不伪造空令牌）', async () => {
    const calls = captureFetch(() => jsonResponse({ ok: true, aborted: false }));
    await abortAgentRun('s1');
    await abortAgentRun('s1', null);
    await abortAgentRun('s1', '');
    expect(calls).toHaveLength(3);
    for (const call of calls) {
      expect(headerOf(call, 'X-Device-Token')).toBeUndefined();
      expect(call.url).toMatch(/\/api\/v1\/agent\/abort$/);
      expect(call.init?.method).toBe('POST');
      expect(parsedBody(call)).toEqual({ sessionId: 's1' });
    }
  });

  it('服务端 403 JSON 错误体：保持现状 reject（不吞错），错误保留 code/status', async () => {
    captureFetch(() => jsonResponse({ error: { code: 'FORBIDDEN', message: '该会话属于其他设备，无权发起运行' } }, 403));
    const err: unknown = await abortAgentRun('s1', 'dt_wrong').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code: 'FORBIDDEN', status: 403 });
  });
});

describe('AgentWorkbench handleStop 接线', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.clear();
    useUiStore.setState({ toasts: [] });
    useApprovalStore.setState({ byCallId: {}, grantedCount: 0 });
    useServerSessionStore.setState({ sessions: [], messages: [], activeSessionId: 's1', deviceToken: 'dt_store' });
    useRunStore.setState({ streaming: true });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    useUiStore.setState({ toasts: [] });
    useApprovalStore.setState({ byCallId: {}, grantedCount: 0 });
    useServerSessionStore.setState({ activeSessionId: null, deviceToken: null, sessions: [], messages: [] });
    useRunStore.setState({ streaming: false });
  });

  async function mountWorkbench(): Promise<HTMLButtonElement> {
    await act(async () => {
      root.render(createElement(AgentWorkbench));
    });
    const stopButton = container.querySelector('button[aria-label="停止任务"]');
    expect(stopButton).toBeTruthy();
    return stopButton as HTMLButtonElement;
  }

  it('点停止：把该会话设备令牌传给 /agent/abort；403 时提示「本地已停止，服务端未确认」', async () => {
    // 经真实 API 写入会话专属令牌（优先于 store 里的令牌），不耦合存储键名
    saveDeviceToken('dt_local', 's1');
    const calls = captureFetch((url) => {
      if (url.includes('/agent/abort')) {
        return jsonResponse({ error: { code: 'FORBIDDEN', message: '该会话属于其他设备，无权发起运行' } }, 403);
      }
      if (url.includes('/api/v1/sessions')) {
        return jsonResponse({ items: [], total: 0, limit: 100, offset: 0, hasMore: false });
      }
      return jsonResponse({});
    });
    const stopButton = await mountWorkbench();
    await act(async () => {
      stopButton.click();
    });
    const abortCall = calls.find((c) => c.url.includes('/agent/abort'));
    expect(abortCall).toBeTruthy();
    expect(abortCall!.url).toMatch(/\/api\/v1\/agent\/abort$/);
    expect(abortCall!.init?.method).toBe('POST');
    expect(parsedBody(abortCall)).toEqual({ sessionId: 's1' });
    expect(headerOf(abortCall, 'X-Device-Token')).toBe('dt_local');
    await vi.waitFor(() => {
      const toasts = useUiStore.getState().toasts;
      expect(toasts.some((t) => t.variant === 'error' && t.message.includes('本地已停止') && t.message.includes('服务端未确认'))).toBe(true);
    });
  });

  it('点停止成功（200 ok/aborted）：先本地清空审批，且不弹任何失败提示', async () => {
    saveDeviceToken('dt_local', 's1');
    useApprovalStore.setState({ byCallId: { c1: pendingApproval('c1') }, grantedCount: 2 });
    let markAbortBodyRead!: () => void;
    const abortBodyRead = new Promise<void>((resolve) => {
      markAbortBodyRead = resolve;
    });
    const calls = captureFetch((url) => {
      if (url.includes('/agent/abort')) {
        return jsonResponseOnRead({ ok: true, aborted: true }, markAbortBodyRead);
      }
      if (url.includes('/api/v1/sessions')) {
        return jsonResponse({ items: [], total: 0, limit: 100, offset: 0, hasMore: false });
      }
      return jsonResponse({});
    });
    const stopButton = await mountWorkbench();
    await act(async () => {
      stopButton.click();
      // 本地收尾是同步的：点击当刻审批已清空，不等服务端确认
      expect(useApprovalStore.getState().byCallId).toEqual({});
      expect(useApprovalStore.getState().grantedCount).toBe(0);
    });
    await act(async () => {
      await abortBodyRead;
      // 让 /agent/abort 的 Promise 链（读体 → 解析 → resolve）彻底落定
      await Promise.resolve();
      await Promise.resolve();
    });
    const abortCall = calls.find((c) => c.url.includes('/agent/abort'));
    expect(abortCall).toBeTruthy();
    expect(parsedBody(abortCall)).toEqual({ sessionId: 's1' });
    expect(headerOf(abortCall, 'X-Device-Token')).toBe('dt_local');
    expect(useUiStore.getState().toasts).toEqual([]);
  });
});
