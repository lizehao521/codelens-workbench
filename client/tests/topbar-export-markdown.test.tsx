// 批次 2.3：TopBar 导出 Markdown 按钮 → GET export.md（带设备令牌）→ 触发浏览器下载。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TopBar } from '../src/components/layout/TopBar';
import { useServerSessionStore } from '../src/stores/serverSessionStore';
import { useSettingsStore } from '../src/stores/settingsStore';
import { useUiStore } from '../src/stores/uiStore';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const INITIAL_SESSION = useServerSessionStore.getState();
const INITIAL_SETTINGS = useSettingsStore.getState();
const INITIAL_UI = useUiStore.getState();

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;
let handler: (url: string) => Response;
const createObjectURL = vi.fn(() => 'blob:mock-md');
const revokeObjectURL = vi.fn();
let clickSpy: ReturnType<typeof vi.spyOn>;
let downloadedName = '';

beforeEach(() => {
  useServerSessionStore.setState({
    ...INITIAL_SESSION,
    activeSessionId: 's1',
    deviceToken: 'tok-topbar',
    sessions: [{ id: 's1', title: '导出 测试/会话' }] as never,
  });
  useSettingsStore.setState({
    ...INITIAL_SETTINGS,
    settings: { ...INITIAL_SETTINGS.settings, provider: 'deepseek', model: 'deepseek-chat' },
  });
  useUiStore.setState({ ...INITIAL_UI, toasts: [] });
  handler = (url) => (url === '/api/v1/sessions/s1/export.md'
    ? new Response('# 导出\n\n正文', { status: 200, headers: { 'Content-Type': 'text/markdown; charset=utf-8' } })
    : new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'not found' } }), { status: 404 }));
  fetchMock = vi.fn(async (input: RequestInfo | URL) => handler(String(input)));
  vi.stubGlobal('fetch', fetchMock);
  (URL as unknown as Record<string, unknown>).createObjectURL = createObjectURL;
  (URL as unknown as Record<string, unknown>).revokeObjectURL = revokeObjectURL;
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  downloadedName = '';
  clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloadedName = this.download;
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  clickSpy.mockRestore();
  delete (URL as unknown as Record<string, unknown>).createObjectURL;
  delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
  vi.unstubAllGlobals();
  useServerSessionStore.setState(INITIAL_SESSION);
  useSettingsStore.setState(INITIAL_SETTINGS);
  useUiStore.setState(INITIAL_UI);
});

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

async function clickExport(): Promise<void> {
  await act(async () => {
    root.render(createElement(TopBar));
  });
  const btn = container.querySelector<HTMLButtonElement>('[aria-label="导出 Markdown"]');
  expect(btn).not.toBeNull();
  expect(btn!.title).toContain('导出 Markdown');
  await act(async () => {
    btn!.click();
  });
  await flush();
}

describe('TopBar 导出 Markdown', () => {
  it('点击导出 → GET /api/v1/sessions/s1/export.md 带 X-Device-Token，并触发 .md 下载', async () => {
    await clickExport();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/sessions/s1/export.md');
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.headers).toMatchObject({ 'X-Device-Token': 'tok-topbar' });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(downloadedName).toBe('导出_测试_会话.md');
    await new Promise((r) => setTimeout(r, 10));
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-md');

    const toasts = useUiStore.getState().toasts;
    expect(toasts.some((t) => t.message === '已导出 Markdown' && t.variant === 'success')).toBe(true);
  });

  it('导出失败（非 2xx JSON 错误体）弹 error toast 且不触发下载', async () => {
    handler = () => new Response(
      JSON.stringify({ error: { code: 'SESSION_NOT_FOUND', message: '会话不存在或已被删除' } }),
      { status: 404, headers: { 'Content-Type': 'application/json' } },
    );
    await clickExport();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(clickSpy).not.toHaveBeenCalled();
    const toasts = useUiStore.getState().toasts;
    expect(toasts.some((t) => t.message === '会话不存在或已被删除' && t.variant === 'error')).toBe(true);
    expect(toasts.some((t) => t.message === '已导出 Markdown')).toBe(false);
  });
});
