// 首屏三要素渲染判据：小屏一眼可核实 + 冗余编码 + 触屏 44px 热区。
// 房屋风格同 tool-approval-bar.test.ts：原生 react-dom/client + act。

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ToolApprovalBar } from '../src/components/product/ToolApprovalBar';
import type { ApprovalVM } from '../src/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function vm(over: Partial<ApprovalVM> = {}): ApprovalVM {
  return {
    approvalId: 'a1',
    callId: 'c1',
    token: 'tok',
    name: 'fs.write',
    arguments: { path: 'a.txt' },
    risk: 'high',
    approvalMode: 'hard',
    reason: '越界写入',
    expiresAt: Date.now() + 240_000,
    mismatchCount: 0,
    effect: null,
    ...over,
  };
}

const body = (): string => container.textContent ?? '';

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(item: ApprovalVM): Promise<void> {
  await act(async () => {
    root.render(createElement(ToolApprovalBar, { approval: item }));
  });
}

describe('首屏三要素（三栏常驻）', () => {
  it('状态 / 风险等级 / 影响范围 三栏同时可见', async () => {
    await render(vm());
    const group = container.querySelector('[role="group"]');
    expect(group).toBeTruthy();
    const label = group?.getAttribute('aria-label') ?? '';
    expect(label).toContain('状态');
    expect(label).toContain('风险等级');
    expect(label).toContain('影响范围');
    expect(body()).toContain('待你确认');
  });

  it('高风险 + 不可逆 effect：三要素给出冗余文字，不只靠颜色', async () => {
    await render(
      vm({
        risk: 'high',
        effect: {
          reversible: false,
          summary: '覆盖 a.txt',
          items: [],
          itemCount: 2,
          recoverable: false,
          recoveryNote: null,
        } as ApprovalVM['effect'],
      }),
    );
    expect(body()).toContain('高风险');
    expect(body()).toContain('不可恢复');
    // 不可逆项带图形符号 aria-hidden，不进读屏重复朗读；文字仍可读
    expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0);
  });

  it('未知 risk 时三要素不出现空白，落「未知风险」兜底', async () => {
    await render(vm({ risk: 'critical' as ApprovalVM['risk'] }));
    expect(body()).toContain('未知风险');
  });

  it('首屏三要素条不出现虚构金额', async () => {
    await render(vm());
    expect(body()).not.toContain('¥');
  });
});

describe('移动端 / 无障碍触点与状态播报', () => {
  it('决策按钮带触屏 44px 热区类（hover:none 媒体查询）', async () => {
    await render(vm());
    const allow = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '允许一次',
    );
    expect(allow).toBeTruthy();
    expect(allow?.className).toContain('[@media(hover:none)]:min-h-11');
  });

  it('快捷键等价按钮仍在（键盘可达，WCAG 2.1.1）', async () => {
    await render(vm());
    const labels = Array.from(container.querySelectorAll('button')).map((b) => b.textContent?.trim());
    expect(labels).toContain('允许一次');
    expect(labels).toContain('拒绝');
    expect(labels).toContain('改参数');
  });
});
