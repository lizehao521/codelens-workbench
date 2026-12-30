// 批次 2.3：SessionPlansSection 接线判据（列表 / 流转 / 详情 / 新建 / 编辑保留 detail / 竞态 / 空错脏数据 / 校验）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SessionPlansSection } from '../src/components/product/SessionPlansSection';
import { useServerSessionStore } from '../src/stores/serverSessionStore';
import { useUiStore } from '../src/stores/uiStore';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const INITIAL_STORE = useServerSessionStore.getState();
const INITIAL_UI = useUiStore.getState();

const PLAN = {
  id: 'p1', sessionId: 's1', runId: null, title: '迁移网关', status: 'draft',
  steps: [{ title: '第一步' }, { title: '第二步' }],
  createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000,
};
const DETAIL = { ...PLAN, steps: [{ title: '第一步', detail: '细节 A' }, { title: '第二步' }] };
const LIST_URL = '/api/v1/sessions/s1/plans';

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;
let custom: ((url: string, method: string, init?: RequestInit) => Response | Promise<Response>) | null;

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function baseHandler(url: string, method: string, init?: RequestInit): Response {
  if (url === LIST_URL && method === 'GET') return jsonRes({ sessionId: 's1', plans: [PLAN] });
  if (url === LIST_URL && method === 'POST') return jsonRes({ plan: { ...PLAN, id: 'p2', title: '新计划' } }, 201);
  if (url === '/api/v1/plans/p1' && method === 'GET') return jsonRes({ plan: DETAIL });
  if (url === '/api/v1/plans/p2' && method === 'GET') return jsonRes({ plan: { ...PLAN, id: 'p2', title: '计划二', steps: [{ title: 'B 步', detail: '细节 B' }] } });
  if (url === '/api/v1/plans/p1/status' && method === 'PATCH') {
    const body = JSON.parse(String(init?.body ?? '{}')) as { status: string };
    return jsonRes({ plan: { ...PLAN, status: body.status } });
  }
  if (url === '/api/v1/plans/p1' && method === 'PUT') return jsonRes({ plan: DETAIL });
  if (url === '/api/v1/sessions/s2/plans' && method === 'GET') {
    return jsonRes({ sessionId: 's2', plans: [{ ...PLAN, id: 'p2', sessionId: 's2', title: '会话二计划' }] });
  }
  return jsonRes({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404);
}

beforeEach(() => {
  custom = null;
  useServerSessionStore.setState({
    ...INITIAL_STORE, activeSessionId: 's1', deviceToken: 'tok-1',
    sessions: [{ id: 's1', title: '会话一' }, { id: 's2', title: '会话二' }] as never,
  });
  useUiStore.setState({ ...INITIAL_UI, toasts: [] });
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    return custom ? custom(url, method, init) : baseHandler(url, method, init);
  });
  vi.stubGlobal('fetch', fetchMock);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  useServerSessionStore.setState(INITIAL_STORE);
  useUiStore.setState(INITIAL_UI);
});

async function flush(): Promise<void> {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

async function render(sessionId: string | null = 's1'): Promise<void> {
  await act(async () => { root.render(createElement(SessionPlansSection, { sessionId })); });
  await flush();
}

function buttons(scope: ParentNode = container): HTMLButtonElement[] {
  return Array.from(scope.querySelectorAll('button'));
}

function buttonByText(text: string): HTMLButtonElement {
  const el = buttons().find((b) => (b.textContent ?? '').trim() === text);
  if (!el) throw new Error(`找不到按钮：${text}`);
  return el;
}

async function click(text: string): Promise<void> {
  await act(async () => { buttonByText(text).click(); });
  await flush();
}

function calls(method: string, url: string): Array<[string, RequestInit]> {
  return fetchMock.mock.calls
    .filter(([u, i]) => String(u) === url && ((i as RequestInit | undefined)?.method ?? 'GET').toUpperCase() === method)
    .map(([u, i]) => [String(u), (i ?? {}) as RequestInit]);
}

function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

async function setFields(labels: [string, string], values: [string, string]): Promise<void> {
  const a = container.querySelector<HTMLInputElement>(`[aria-label="${labels[0]}"]`);
  const b = container.querySelector<HTMLTextAreaElement>(`[aria-label="${labels[1]}"]`);
  expect(a).not.toBeNull();
  expect(b).not.toBeNull();
  await act(async () => { setValue(a!, values[0]); setValue(b!, values[1]); });
}

function toasts(): Array<{ message: string; variant: string }> {
  return useUiStore.getState().toasts;
}

describe('SessionPlansSection', () => {
  it('挂载后拉取计划列表并渲染标题 / 中文状态 / 步骤数', async () => {
    await render();
    expect(calls('GET', LIST_URL).length).toBeGreaterThan(0);
    expect(container.textContent).toContain('迁移网关');
    expect(container.textContent).toContain('草稿');
    expect(container.textContent).toContain('2 个步骤');
  });

  it('批准 → PATCH /api/v1/plans/p1/status，body {"status":"approved"} 且带令牌', async () => {
    await render();
    await click('批准');
    const patch = calls('PATCH', '/api/v1/plans/p1/status')[0];
    expect(patch).toBeTruthy();
    expect(String(patch[1].body)).toBe('{"status":"approved"}');
    expect(patch[1].headers).toMatchObject({ 'X-Device-Token': 'tok-1' });
  });

  it('详情 → GET /api/v1/plans/p1 并展示步骤明细', async () => {
    await render();
    await click('详情');
    expect(calls('GET', '/api/v1/plans/p1').length).toBe(1);
    expect(container.textContent).toContain('细节 A');
  });

  it('新建计划 → POST /api/v1/sessions/s1/plans（steps 每行一个）', async () => {
    await render();
    await click('新建计划');
    await setFields(['新计划标题', '新计划步骤'], ['新计划', '步骤 A\n\n步骤 B\n  ']);
    await click('创建计划');
    const post = calls('POST', LIST_URL)[0];
    expect(post).toBeTruthy();
    expect(JSON.parse(String(post[1].body))).toEqual({
      title: '新计划', steps: [{ title: '步骤 A' }, { title: '步骤 B' }],
    });
    expect(post[1].headers).toMatchObject({ 'X-Device-Token': 'tok-1' });
  });

  it('编辑保存 → PUT /api/v1/plans/p1 且按标题保留原 detail，新步骤无 detail', async () => {
    await render();
    await click('详情');
    await click('编辑');
    await setFields(['计划标题', '计划步骤'], ['改名后的计划', '第一步\n新增步骤']);
    await click('保存');
    const put = calls('PUT', '/api/v1/plans/p1')[0];
    expect(put).toBeTruthy();
    expect(JSON.parse(String(put[1].body))).toEqual({
      title: '改名后的计划',
      steps: [{ title: '第一步', detail: '细节 A' }, { title: '新增步骤' }],
    });
    expect(toasts().some((t) => t.message === '已保存计划' && t.variant === 'success')).toBe(true);
  });

  it('done / cancelled 状态不渲染任何流转按钮', async () => {
    custom = (url, method) => (url === LIST_URL && method === 'GET'
      ? jsonRes({ sessionId: 's1', plans: [{ ...PLAN, id: 'pd', status: 'done' }, { ...PLAN, id: 'pc', status: 'cancelled' }] })
      : baseHandler(url, method));
    await render();
    const texts = buttons().map((b) => b.textContent?.trim() ?? '');
    for (const label of ['批准', '开始执行', '标记完成', '退回草稿', '取消计划']) {
      expect(texts).not.toContain(label);
    }
    expect(container.textContent).toContain('已完成');
    expect(container.textContent).toContain('已取消');
  });

  it('状态流转失败（409 JSON 错误体）弹 error toast 且显示服务端原因', async () => {
    custom = (url, method, init) => (url === '/api/v1/plans/p1/status' && method === 'PATCH'
      ? jsonRes({ error: { code: 'PLAN_INVALID_TRANSITION', message: '计划状态不允许从 done 流转到 approved' } }, 409)
      : baseHandler(url, method, init));
    await render();
    await click('批准');
    expect(toasts().some((t) => t.variant === 'error' && t.message.includes('不允许'))).toBe(true);
  });

  it('空态：无计划显示「本次会话还没有计划」', async () => {
    custom = (url, method) => (url === LIST_URL && method === 'GET'
      ? jsonRes({ sessionId: 's1', plans: [] })
      : baseHandler(url, method));
    await render();
    expect(container.textContent).toContain('本次会话还没有计划');
  });

  it('切会话：新响应前不渲染旧会话数据，并重置展开/编辑态', async () => {
    await render('s1');
    await click('详情');
    expect(container.textContent).toContain('细节 A');
    let release: (() => void) | null = null;
    custom = (url, method, init) => {
      if (url === '/api/v1/sessions/s2/plans' && method === 'GET') {
        return new Promise<Response>((resolve) => {
          release = () => resolve(jsonRes({ sessionId: 's2', plans: [{ ...PLAN, id: 'p2', sessionId: 's2', title: '会话二计划' }] }));
        });
      }
      return baseHandler(url, method, init);
    };
    await act(async () => { root.render(createElement(SessionPlansSection, { sessionId: 's2' })); });
    await flush();
    expect(container.textContent).not.toContain('迁移网关');
    expect(container.textContent).not.toContain('细节 A');
    expect(container.textContent).toContain('加载中');
    await act(async () => { release?.(); });
    await flush();
    expect(container.textContent).toContain('会话二计划');
    expect(buttons().some((b) => ['收起', '编辑', '保存'].includes((b.textContent ?? '').trim()))).toBe(false);
  });

  it('脏数据兜底：plans / steps 非数组或字段缺失不崩溃', async () => {
    custom = (url, method) => (url === LIST_URL && method === 'GET'
      ? jsonRes({ sessionId: 's1', plans: [{ ...PLAN, title: null, steps: null }] })
      : baseHandler(url, method));
    await render();
    expect(container.textContent).toContain('（未命名计划）');
    expect(container.textContent).toContain('0 个步骤');
    custom = (url, method) => (url === LIST_URL && method === 'GET'
      ? jsonRes({ sessionId: 's1', plans: 'oops' })
      : baseHandler(url, method));
    await click('刷新');
    expect(container.textContent).toContain('本次会话还没有计划');
  });

  it('前端校验：标题超长 / 空步骤 / 步骤超长 / 步骤过多均拦截且不发 POST', async () => {
    await render();
    await click('新建计划');
    const bad: Array<[string, string, string]> = [
      ['x'.repeat(201), 'ok', '计划标题不能超过 200 字符'],
      ['', '  \n ', '请至少填写一个步骤'],
      ['', 'x'.repeat(501), '步骤标题不能超过 500 字符'],
      ['', Array.from({ length: 51 }, (_, i) => `s${i}`).join('\n'), '步骤不能超过 50 个'],
    ];
    for (const [title, raw, msg] of bad) {
      await setFields(['新计划标题', '新计划步骤'], [title, raw]);
      await click('创建计划');
      expect(toasts().some((t) => t.variant === 'error' && t.message === msg)).toBe(true);
    }
    expect(calls('POST', LIST_URL).length).toBe(0);
  });

  it('详情竞态：后点 p2 先返回，迟到的 p1 响应不得覆盖；收起丢弃在途响应', async () => {
    let releaseP1: (() => void) | null = null;
    custom = (url, method, init) => {
      if (url === LIST_URL && method === 'GET') {
        return jsonRes({ sessionId: 's1', plans: [PLAN, { ...PLAN, id: 'p2', title: '计划二' }] });
      }
      if (url === '/api/v1/plans/p1' && method === 'GET') {
        return new Promise<Response>((resolve) => {
          releaseP1 = () => resolve(jsonRes({ plan: { ...DETAIL, steps: [{ title: '第一步', detail: '细节 A' }] } }));
        });
      }
      return baseHandler(url, method, init);
    };
    await render();
    const detailBtn = (title: string): HTMLButtonElement => {
      const li = Array.from(container.querySelectorAll('li')).find((el) => (el.textContent ?? '').includes(title));
      const b = Array.from(li?.querySelectorAll('button') ?? []).find((x) => (x.textContent ?? '').trim() === '详情');
      if (!b) throw new Error(`找不到详情按钮：${title}`);
      return b;
    };
    await act(async () => { detailBtn('迁移网关').click(); });
    await act(async () => { detailBtn('计划二').click(); });
    await flush();
    expect(container.textContent).toContain('细节 B');
    await act(async () => { releaseP1?.(); });
    await flush();
    expect(container.textContent).toContain('细节 B');
    expect(container.textContent).not.toContain('细节 A');

    // 收起丢弃在途详情
    await click('收起');
    await act(async () => { detailBtn('迁移网关').click(); });
    await flush();
    await click('收起');
    await act(async () => { releaseP1?.(); });
    await flush();
    expect(container.textContent).not.toContain('细节 A');
  });
});
