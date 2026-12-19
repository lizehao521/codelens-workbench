// A｜例行任务设置分区（RoutinesZone）行为判据。
//
// 判据：
//   1. 列表渲染 title / cron / 下次时间 / 预算读数；
//   2. cron 非法 → **提交前**就报错（不调用 createRoutine，文案含 cron 原因）；
//   3. 合法提交 → createRoutine 收到 {title, prompt, cron}；
//   4. enabled 开关立即 PATCH（没有「保存」按钮）；
//   5. 「立即运行」调用 runRoutine。
// 反向校验：把 cronError 校验删掉，第 2 条必红（会发 POST）。

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';

const mocks = vi.hoisted(() => ({
  createRoutine: vi.fn(),
  patchRoutine: vi.fn(),
  deleteRoutine: vi.fn(),
  runRoutine: vi.fn(),
  listRoutines: vi.fn(),
  getRoutineBudget: vi.fn(),
}));

vi.mock('../src/services/api', () => ({
  createRoutine: mocks.createRoutine,
  patchRoutine: mocks.patchRoutine,
  deleteRoutine: mocks.deleteRoutine,
  runRoutine: mocks.runRoutine,
  listRoutines: mocks.listRoutines,
  getRoutineBudget: mocks.getRoutineBudget,
}));

import { RoutinesZone } from '../src/components/settings/RoutinesZone';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function render(): Promise<void> {
  await act(async () => {
    root.render(createElement(RoutinesZone));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function byLabel(label: string): HTMLInputElement | HTMLTextAreaElement {
  const el = container.querySelector(`[aria-label="${label}"]`);
  if (!el) throw new Error(`找不到输入框：${label}`);
  return el as HTMLInputElement | HTMLTextAreaElement;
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
  mocks.createRoutine.mockResolvedValue({ routine: {} });
  mocks.patchRoutine.mockResolvedValue({ routine: {} });
  mocks.deleteRoutine.mockResolvedValue(undefined);
  mocks.runRoutine.mockResolvedValue({ routine: {}, sessionId: 'abcdef123456' });
  mocks.listRoutines.mockResolvedValue({
    items: [
      {
        id: 'r1',
        title: '每日巡检',
        prompt: 'p',
        cron: '0 9 * * *',
        enabled: true,
        lastRunAt: null,
        nextRunAt: new Date('2026-12-20T09:00:00').getTime(),
        lastSkipReason: null,
        createdAt: 1,
        updatedAt: 1,
      },
    ],
  });
  mocks.getRoutineBudget.mockResolvedValue({
    used: 1200,
    limit: 50000,
    day: '2026-12-19',
    exhausted: false,
    remaining: 48800,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('RoutinesZone', () => {
  it('渲染列表 + 预算读数', async () => {
    await render();
    const text = container.textContent ?? '';
    expect(text).toContain('每日巡检');
    expect(text).toContain('0 9 * * *');
    expect(text).toContain('今日已用');
    expect(text).toContain('50.0k'); // formatTokens 口径：千分位缩写
    expect(text).not.toContain('已达上限');
    expect(mocks.listRoutines).toHaveBeenCalledTimes(1);
    expect(mocks.getRoutineBudget).toHaveBeenCalledTimes(1);
  });

  it('cron 非法 → 提交前报错，不调用 createRoutine', async () => {
    await render();
    await act(async () => {
      setValue(byLabel('例行任务标题'), '巡检');
      setValue(byLabel('例行任务提示词'), '看看日志');
      setValue(byLabel('cron 表达式'), 'every minute');
    });
    await act(async () => {
      buttonByText('创建').click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(mocks.createRoutine).not.toHaveBeenCalled();
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent ?? '').toMatch(/cron/);
  });

  it('合法提交 → createRoutine 收到 title/prompt/cron', async () => {
    await render();
    await act(async () => {
      setValue(byLabel('例行任务标题'), '巡检');
      setValue(byLabel('例行任务提示词'), '看看日志');
      setValue(byLabel('cron 表达式'), '0 9 * * *');
    });
    await act(async () => {
      buttonByText('创建').click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(mocks.createRoutine).toHaveBeenCalledWith({ title: '巡检', prompt: '看看日志', cron: '0 9 * * *' });
  });

  it('enabled 开关立刻 PATCH', async () => {
    await render();
    const toggle = container.querySelector('[role="switch"]');
    expect(toggle).toBeTruthy();
    await act(async () => {
      (toggle as HTMLButtonElement).click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(mocks.patchRoutine).toHaveBeenCalledWith('r1', { enabled: false });
  });

  it('立即运行 → runRoutine', async () => {
    await render();
    await act(async () => {
      buttonByText('立即运行').click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(mocks.runRoutine).toHaveBeenCalledWith('r1');
  });
});
