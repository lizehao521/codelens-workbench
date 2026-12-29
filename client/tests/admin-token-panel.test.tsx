// 管理员令牌面板（AdminTokenPanel）行为判据。
// 判据：初始未配置/预置已配置文案；输入后保存 → store 等于输入值、状态变为已配置、输入框清空；
// 空输入时保存按钮禁用且点击不清除已有令牌；清除 → store 为空。

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { AdminTokenPanel } from '../src/components/settings/AdminTokenPanel';
import { clearAdminToken, getAdminToken, setAdminToken } from '../src/services/admin-token';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function render(): Promise<void> {
  await act(async () => {
    root.render(createElement(AdminTokenPanel));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

function setValue(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function inputByLabel(label: string): HTMLInputElement {
  const el = container.querySelector(`[aria-label="${label}"]`);
  if (!el) throw new Error(`找不到输入框：${label}`);
  return el as HTMLInputElement;
}

function buttonByText(text: string): HTMLButtonElement {
  const el = Array.from(container.querySelectorAll('button')).find((b) =>
    (b.textContent ?? '').includes(text),
  );
  if (!el) throw new Error(`找不到按钮：${text}`);
  return el;
}

const UNCONFIGURED_TEXT = '当前：未配置（服务端未设 ADMIN_TOKEN 且本机访问时可用）';
const CONFIGURED_TEXT = '当前：已配置（已携带 X-Codelens-Admin-Token）';

beforeEach(() => {
  clearAdminToken();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  clearAdminToken();
  try {
    sessionStorage.clear();
  } catch {
    // storage 不可用时忽略。
  }
});

describe('AdminTokenPanel', () => {
  it('初始显示未配置状态，保存按钮在空输入时禁用', async () => {
    await render();
    const text = container.textContent ?? '';
    expect(text).toContain('管理员令牌（管理面）');
    expect(text).toContain(UNCONFIGURED_TEXT);
    expect(buttonByText('保存令牌').disabled).toBe(true);
  });

  it('输入令牌后保存 → store 等于输入值、状态变为已配置且输入框清空', async () => {
    await render();
    await act(async () => {
      setValue(inputByLabel('管理员令牌'), '  adm-panel-1  ');
    });
    expect(buttonByText('保存令牌').disabled).toBe(false);
    await act(async () => {
      buttonByText('保存令牌').click();
    });
    expect(getAdminToken()).toBe('adm-panel-1');
    expect(container.textContent ?? '').toContain(CONFIGURED_TEXT);
    expect(inputByLabel('管理员令牌').value).toBe('');
    expect(buttonByText('保存令牌').disabled).toBe(true);
  });

  it('已配置时用空输入点保存不会清除已有令牌（清除需用独立按钮）', async () => {
    setAdminToken('adm-panel-keep');
    await render();
    expect(container.textContent ?? '').toContain(CONFIGURED_TEXT);
    const saveButton = buttonByText('保存令牌');
    expect(saveButton.disabled).toBe(true);
    await act(async () => {
      saveButton.click();
    });
    expect(getAdminToken()).toBe('adm-panel-keep');
    expect(container.textContent ?? '').toContain(CONFIGURED_TEXT);
  });

  it('仅 sessionStorage 有值（内存为空）时挂载也识别为已配置', async () => {
    // 模拟「同页刷新后模块内存清空但 sessionStorage 仍在」：clear 后直接写 storage。
    clearAdminToken();
    sessionStorage.setItem('codelens.admin-token.v1', 'adm-from-storage');
    await render();
    expect(container.textContent ?? '').toContain(CONFIGURED_TEXT);
    expect(getAdminToken()).toBe('adm-from-storage');
  });

  it('点击清除令牌 → store 为空且回到未配置状态', async () => {
    setAdminToken('adm-panel-2');
    await render();
    expect(container.textContent ?? '').toContain('当前：已配置');
    await act(async () => {
      buttonByText('清除令牌').click();
    });
    expect(getAdminToken()).toBe('');
    expect(container.textContent ?? '').toContain(UNCONFIGURED_TEXT);
  });
});
