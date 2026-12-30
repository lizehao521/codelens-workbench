// 批次 2.3 客户端接线：plans 5 端点 URL 编码 / HTTP 方法 / JSON body / 设备令牌头。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createSessionPlan,
  getPlan,
  listSessionPlans,
  replacePlan,
  updatePlanStatus,
} from '../src/services/api-plans';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ plan: { id: 'p1' }, plans: [] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function callOf(fetchMock: ReturnType<typeof vi.fn>, idx = 0): [string, RequestInit] {
  return fetchMock.mock.calls[idx] as unknown as [string, RequestInit];
}

describe('api-plans 五个端点', () => {
  it('listSessionPlans → GET /sessions/:sessionId/plans（编码）', async () => {
    const fetchMock = stubFetch();
    await listSessionPlans('s/1', 'tok-1');
    const [url, init] = callOf(fetchMock);
    expect(url).toBe('/api/v1/sessions/s%2F1/plans');
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.headers).toMatchObject({ 'X-Device-Token': 'tok-1' });
  });

  it('getPlan → GET /plans/:planId（编码）', async () => {
    const fetchMock = stubFetch();
    await getPlan('p/1', 'tok-2');
    const [url, init] = callOf(fetchMock);
    expect(url).toBe('/api/v1/plans/p%2F1');
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.headers).toMatchObject({ 'X-Device-Token': 'tok-2' });
  });

  it('createSessionPlan → POST /sessions/:sessionId/plans + JSON body', async () => {
    const fetchMock = stubFetch();
    const input = { title: '计划 A', steps: [{ title: '步骤 1' }, { title: '步骤 2', detail: '细节' }] };
    await createSessionPlan('s/1', input, 'tok-3');
    const [url, init] = callOf(fetchMock);
    expect(url).toBe('/api/v1/sessions/s%2F1/plans');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual(input);
    expect(init.headers).toMatchObject({ 'X-Device-Token': 'tok-3', 'Content-Type': 'application/json' });
  });

  it('replacePlan → PUT /plans/:planId + JSON body', async () => {
    const fetchMock = stubFetch();
    const input = { title: '改', steps: [{ title: '新步骤' }] };
    await replacePlan('p/1', input, 'tok-4');
    const [url, init] = callOf(fetchMock);
    expect(url).toBe('/api/v1/plans/p%2F1');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual(input);
    expect(init.headers).toMatchObject({ 'X-Device-Token': 'tok-4' });
  });

  it('updatePlanStatus → PATCH /plans/:planId/status + { status } body', async () => {
    const fetchMock = stubFetch();
    await updatePlanStatus('p/1', 'approved', 'tok-5');
    const [url, init] = callOf(fetchMock);
    expect(url).toBe('/api/v1/plans/p%2F1/status');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(String(init.body))).toEqual({ status: 'approved' });
    expect(init.headers).toMatchObject({ 'X-Device-Token': 'tok-5' });
  });
});
