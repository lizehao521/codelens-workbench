// 批次 2.3 客户端接线：会话 Markdown 导出（非 JSON 响应）与 token 用量对账端点。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportSessionMarkdown, getSessionUsage, type SessionUsage } from '../src/services/api-sessions';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('api-sessions 导出与用量端点', () => {
  it('exportSessionMarkdown：GET /sessions/:id/export.md、编码 id、带设备令牌、返回纯文本', async () => {
    const markdown = '# 会话导出\n\n- 消息 1\n';
    const fetchMock = vi.fn(async () => new Response(markdown, {
      status: 200,
      headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(exportSessionMarkdown('s/1', 'tok-export')).resolves.toBe(markdown);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/sessions/s%2F1/export.md');
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.headers).toMatchObject({ 'X-Device-Token': 'tok-export' });
  });

  it('exportSessionMarkdown：responseType=text 不尝试 JSON.parse（非 JSON 文本原样返回）', async () => {
    const raw = 'plain markdown {not json';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(raw, { status: 200 })));
    await expect(exportSessionMarkdown('s1', 'tok')).resolves.toBe(raw);
  });

  it('getSessionUsage：GET /sessions/:id/usage、编码 id、带设备令牌、返回用量结构', async () => {
    const usage: SessionUsage = {
      sessionId: 's/1',
      promptTokens: 1200,
      completionTokens: 300,
      totalTokens: 1500,
      byMessage: [{ id: 'm1', seq: 1, role: 'assistant', promptTokens: 1200, completionTokens: 300 }],
    };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(usage), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getSessionUsage('s/1', 'tok-usage')).resolves.toEqual(usage);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/sessions/s%2F1/usage');
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.headers).toMatchObject({ 'X-Device-Token': 'tok-usage' });
  });
});
