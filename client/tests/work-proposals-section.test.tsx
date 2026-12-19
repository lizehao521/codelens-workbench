// B｜工作提案（WorkProposalsSection）行为判据。
//
// 判据：
//   1. pending 列表渲染 title / source 标签（backlog → 「backlog」，plan-active → 「计划」）/ why；
//   2. 「生成提案」只调 generateProposals（扫描），不调 approve —— 待批不自动执行（硬闸 1）；
//   3. 「拒绝」→ rejectProposal，条目从 pending 列表消失（rejected 隐藏）；
//   4. 「批准」→ approveProposal，并走既有会话跳转（loadList + selectSession）；
//   5. 批准返回 429 文案时原样弹出该文案（预算闸提示不被吞成「失败」）。
// 反向校验：把 approve 后的 selectSession 去掉，第 4 条必红。

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';

const mocks = vi.hoisted(() => ({
  listProposals: vi.fn(),
  generateProposals: vi.fn(),
  approveProposal: vi.fn(),
  rejectProposal: vi.fn(),
  pushToast: vi.fn(),
  loadList: vi.fn(),
  selectSession: vi.fn(),
}));

vi.mock('../src/services/api', () => ({
  listProposals: mocks.listProposals,
  generateProposals: mocks.generateProposals,
  approveProposal: mocks.approveProposal,
  rejectProposal: mocks.rejectProposal,
}));

vi.mock('../src/stores/uiStore', () => ({
  useUiStore: (selector: (s: { pushToast: typeof mocks.pushToast }) => unknown) =>
    selector({ pushToast: mocks.pushToast }),
}));

vi.mock('../src/stores/serverSessionStore', () => ({
  useServerSessionStore: {
    getState: () => ({ loadList: mocks.loadList, selectSession: mocks.selectSession }),
  },
}));

import { WorkProposalsSection } from '../src/components/product/WorkProposalsSection';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const PENDING = [
  {
    id: 'p1',
    title: 'backlog：工具 fs.write 被安全网关拒绝 [b1]',
    why: 'backlog 条目 b1 状态为 open，累计 3 条缺陷记录',
    source: 'backlog-open',
    status: 'pending',
    createdAt: Date.now(),
    decidedAt: null,
  },
  {
    id: 'p2',
    title: '计划：迁移到新网关 [p-run]',
    why: '计划面板中的条目处于 running',
    source: 'plan-active',
    status: 'pending',
    createdAt: Date.now(),
    decidedAt: null,
  },
];

async function render(): Promise<void> {
  await act(async () => {
    root.render(createElement(WorkProposalsSection));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

function buttonByText(text: string): HTMLButtonElement {
  const el = Array.from(container.querySelectorAll('button')).find((b) =>
    (b.textContent ?? '').includes(text),
  );
  if (!el) throw new Error(`找不到按钮：${text}`);
  return el;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listProposals.mockResolvedValue({ items: PENDING });
  mocks.generateProposals.mockResolvedValue({ created: [], duplicated: 2, scanned: 2 });
  mocks.approveProposal.mockResolvedValue({
    proposal: { ...PENDING[0], status: 'approved', decidedAt: Date.now() },
    sessionId: 'sess-123',
  });
  mocks.rejectProposal.mockResolvedValue({ proposal: { ...PENDING[0], status: 'rejected' } });
  mocks.loadList.mockResolvedValue(undefined);
  mocks.selectSession.mockResolvedValue(undefined);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('WorkProposalsSection', () => {
  it('渲染 pending 提案：title / source 标签 / why', async () => {
    await render();
    const text = container.textContent ?? '';
    expect(text).toContain('backlog：工具 fs.write 被安全网关拒绝 [b1]');
    expect(text).toContain('计划：迁移到新网关 [p-run]');
    expect(text).toContain('backlog');
    expect(text).toContain('计划');
    expect(text).toContain('累计 3 条缺陷记录');
    expect(mocks.listProposals).toHaveBeenCalledWith('pending');
  });

  it('「生成提案」只扫描，不触发任何 approve', async () => {
    await render();
    await act(async () => {
      buttonByText('生成提案').click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(mocks.generateProposals).toHaveBeenCalledTimes(1);
    expect(mocks.approveProposal).not.toHaveBeenCalled();
  });

  it('拒绝 → rejectProposal，条目从待批列表消失', async () => {
    await render();
    // 拒绝后 reload 会重新拉 pending：服务端此时已不含被拒条目
    mocks.listProposals.mockResolvedValue({ items: [PENDING[1]] });
    await act(async () => {
      buttonByText('拒绝').click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(mocks.rejectProposal).toHaveBeenCalledWith('p1');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const text = container.textContent ?? '';
    expect(text).not.toContain('backlog：工具 fs.write 被安全网关拒绝 [b1]');
    expect(text).toContain('计划：迁移到新网关 [p-run]');
  });

  it('批准 → approveProposal 并跳转到新会话（loadList + selectSession）', async () => {
    await render();
    await act(async () => {
      buttonByText('批准执行').click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(mocks.approveProposal).toHaveBeenCalledWith('p1');
    expect(mocks.loadList).toHaveBeenCalled();
    expect(mocks.selectSession).toHaveBeenCalledWith('sess-123');
  });

  it('预算超限（429）→ 原样弹出服务端文案', async () => {
    mocks.approveProposal.mockRejectedValue(
      new Error('今日 token 预算已用尽（50000/50000），提案未执行；明天自动重置或提高 ROUTINE_DAILY_TOKEN_BUDGET'),
    );
    await render();
    await act(async () => {
      buttonByText('批准执行').click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const toast = mocks.pushToast.mock.calls.at(-1)?.[0] as { message: string; variant: string };
    expect(toast.message).toContain('预算已用尽');
    expect(toast.variant).toBe('error');
    expect(mocks.selectSession).not.toHaveBeenCalled();
  });

  it('无待批提案 → 给出「生成提案」引导', async () => {
    mocks.listProposals.mockResolvedValue({ items: [] });
    await render();
    expect(container.textContent ?? '').toContain('没有待批提案');
  });
});
