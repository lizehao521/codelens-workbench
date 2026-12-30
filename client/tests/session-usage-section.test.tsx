// 批次 2.3：SessionUsageSection 接线判据（用量总计 / 明细截断 / 切会话 / 错误 / 空态 / 脏数据）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SessionUsageSection } from '../src/components/product/SessionUsageSection';
import { useServerSessionStore } from '../src/stores/serverSessionStore';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const INITIAL_STORE = useServerSessionStore.getState();

const USAGE = {
  sessionId: 's1',
  promptTokens: 1234,
  completionTokens: 56,
  totalTokens: 1290,
  byMessage: Array.from({ length: 10 }, (_, i) => ({
    id: `m${i + 1}`,
    seq: 10 - i,
    role: 'assistant',
    promptTokens: 100,
    completionTokens: 5,
  })),
};

let container: HTMLDivElement;
let root: Root;
let handler: (url: string, init?: RequestInit) => Response | Promise<Response>;

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

beforeEach(() => {
  useServerSessionStore.setState({ ...INITIAL_STORE, activeSessionId: 's1', deviceToken: 'tok-usage' });
  handler = (url) => (url === '/api/v1/sessions/s1/usage'
    ? jsonRes(USAGE)
    : jsonRes({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404));
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => handler(String(input), init)));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  useServerSessionStore.setState(INITIAL_STORE);
});

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

async function show(sessionId: string | null): Promise<void> {
  await act(async () => {
    root.render(createElement(SessionUsageSection, { sessionId }));
  });
  await flush();
}

describe('SessionUsageSection', () => {
  it('挂载后 GET usage 渲染总计三格，明细最多 8 条并注明总数', async () => {
    await show('s1');
    const fetchMock = vi.mocked(fetch);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/sessions/s1/usage');
    expect(init.headers).toMatchObject({ 'X-Device-Token': 'tok-usage' });
    const text = container.textContent ?? '';
    expect(text).toContain('用量对账');
    expect(text).toContain((1234).toLocaleString());
    expect(text).toContain((56).toLocaleString());
    expect(text).toContain((1290).toLocaleString());
    expect(container.querySelectorAll('li').length).toBe(8);
    expect(text).toContain('共 10 条');
    expect(text).toContain('仅显示前 8 条');
  });

  it('未选会话时不发请求并显示提示', async () => {
    await show(null);
    expect(fetch).not.toHaveBeenCalled();
    expect(container.textContent).toContain('选择会话后显示 token 用量');
  });

  it('切会话：第二会话响应返回前不渲染第一会话旧数据（显示加载中）', async () => {
    await show('s1');
    expect(container.textContent).toContain((1234).toLocaleString());
    let release: (() => void) | null = null;
    handler = () => new Promise<Response>((resolve) => {
      release = () => resolve(jsonRes({ sessionId: 's2', promptTokens: 7, completionTokens: 3, totalTokens: 10, byMessage: [] }));
    });
    await act(async () => {
      root.render(createElement(SessionUsageSection, { sessionId: 's2' }));
    });
    await flush();
    const textBefore = container.textContent ?? '';
    expect(textBefore).not.toContain((1234).toLocaleString());
    expect(textBefore).toContain('加载中');
    await act(async () => { release?.(); });
    await flush();
    expect(container.textContent).toContain('10');
    expect(container.textContent).not.toContain((1234).toLocaleString());
  });

  it('错误态：非 2xx JSON 错误体显示服务端 message', async () => {
    handler = () => jsonRes({ error: { code: 'SESSION_NOT_FOUND', message: '会话不存在或已被删除' } }, 404);
    await show('s1');
    expect(container.textContent).toContain('会话不存在或已被删除');
  });

  it('空态：总量全 0 显示「暂无 usage 记录」', async () => {
    handler = () => jsonRes({ sessionId: 's1', promptTokens: 0, completionTokens: 0, totalTokens: 0, byMessage: [] });
    await show('s1');
    expect(container.textContent).toContain('暂无 usage 记录');
  });

  it('脏数据兜底：byMessage 非数组 / 条目字段缺失或非数值不崩溃，按 0 格式化', async () => {
    handler = () => jsonRes({
      sessionId: 's1', promptTokens: 5, completionTokens: 6, totalTokens: 11,
      byMessage: [null, { id: 'm1', seq: 'bad', role: 123, promptTokens: '9', completionTokens: null }],
    });
    await show('s1');
    const text = container.textContent ?? '';
    expect(text).toContain('5');
    expect(text).toContain('11');
    expect(container.querySelectorAll('li').length).toBe(2);
    expect(text).toContain('#0');
    expect(text).toContain('0 / 0');

    handler = () => jsonRes({ sessionId: 's1', promptTokens: 'x', completionTokens: null, totalTokens: undefined, byMessage: 'oops' });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label="刷新用量"]')!.click();
    });
    await flush();
    expect(container.textContent).toContain('暂无 usage 记录');
  });
});
