// 闸门-1（前端侧）：思考深度选择器必须恰好四档、默认档唯一、流式中禁用。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { fireEvent } from '@testing-library/react';
import { ThinkingLevelSelector } from '../src/components/product/ThinkingLevelSelector';
import { useComposerStore } from '../src/stores/composerStore';
import { DEFAULT_THINKING_LEVEL } from '../src/types/orchestration';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  useComposerStore.setState({ thinkingLevel: DEFAULT_THINKING_LEVEL });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useComposerStore.setState({ thinkingLevel: DEFAULT_THINKING_LEVEL });
});

function radios(): HTMLButtonElement[] {
  return Array.from(container.querySelectorAll('button[role="radio"]')) as HTMLButtonElement[];
}

describe('ThinkingLevelSelector（闸门-1：仅 0/1/2/3 四档）', () => {
  it('恰好渲染 0/1/2/3 四档', () => {
    act(() => root.render(createElement(ThinkingLevelSelector, {})));
    expect(radios()).toHaveLength(4);
    const labels = radios().map((b) => b.textContent ?? '');
    for (const lv of [0, 1, 2, 3]) {
      expect(labels.some((t) => t.includes(`${lv} ·`))).toBe(true);
    }
  });

  it('默认档 1 选中，且唯一选中项带“默认”角标', () => {
    act(() => root.render(createElement(ThinkingLevelSelector, {})));
    const checked = radios().filter((b) => b.getAttribute('aria-checked') === 'true');
    expect(checked).toHaveLength(1);
    expect(checked[0]!.textContent).toContain('1 ·');
    expect(checked[0]!.textContent).toContain('默认');
  });

  it('点击档位写入 store', () => {
    act(() => root.render(createElement(ThinkingLevelSelector, {})));
    act(() => fireEvent.click(radios()[3]!));
    expect(useComposerStore.getState().thinkingLevel).toBe(3);
  });

  it('流式中（disabled）四档全 aria-disabled，且点击不改变 store', () => {
    act(() => root.render(createElement(ThinkingLevelSelector, { disabled: true })));
    for (const b of radios()) {
      expect(b.getAttribute('aria-disabled')).toBe('true');
      expect(b.disabled).toBe(true);
    }
    // disabled 按钮不派发 click；即便派发也必须保持默认档（改档无效）。
    act(() => fireEvent.click(radios()[3]!));
    expect(useComposerStore.getState().thinkingLevel).toBe(DEFAULT_THINKING_LEVEL);
  });
});