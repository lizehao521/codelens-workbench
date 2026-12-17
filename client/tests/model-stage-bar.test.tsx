/**
 * C 刀 · 模型阶段条（4.8 / 5.4 UI 层）：
 *  1. 两槽都未启用时整条不渲染（缺省零回归的视觉落点，不许出现空壳）；
 *  2. 只渲染已启用的段（未启用段省略，而不是灰占位）；
 *  3. 槽位降级时该段带「降级」徽标（与删除线双通道）。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ModelStageBar } from '../src/components/product/ModelStageBar';
import { useRunStore } from '../src/stores/runStore';
import type { RunReport } from '../src/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  useRunStore.getState().reset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function renderBar(): Promise<void> {
  await act(async () => {
    root.render(createElement(ModelStageBar));
  });
}

function barText(): string {
  return container.querySelector('[data-testid="model-stage-bar"]')?.textContent ?? '';
}

describe('ModelStageBar · 已启用段省略', () => {
  it('两槽都未启用时不渲染整条', async () => {
    await renderBar();
    expect(container.querySelector('[data-testid="model-stage-bar"]')).toBeNull();
  });

  it('仅启用思考槽：出现「思考」段，不出现 Refine 段', async () => {
    act(() => {
      useRunStore.setState({
        report: {
          runId: 'r1',
          slotCost: { reasoner: { promptTokens: 10, completionTokens: 20, calls: 1, durationMs: 500, degraded: false } },
        } as unknown as RunReport,
      });
    });
    await renderBar();
    expect(barText()).toContain('思考');
    expect(barText()).not.toContain('Refine');
    // 首尾两段（准备 / 执行 / 回灌）始终在，构成完整语义链。
    expect(barText()).toContain('准备');
    expect(barText()).toContain('执行');
  });

  it('仅启用修饰槽：出现 Refine 段，不出现思考段', async () => {
    act(() => {
      useRunStore.setState({
        report: {
          runId: 'r2',
          slotCost: { refine: { promptTokens: 1, completionTokens: 2, calls: 1, durationMs: 10 } },
        } as unknown as RunReport,
      });
    });
    await renderBar();
    expect(barText()).toContain('Refine');
    expect(barText()).not.toContain('思考');
  });

  it('思考槽降级：该段出现「降级」徽标', async () => {
    act(() => {
      useRunStore.setState({
        degradedSlots: [{ slot: 'reasoner', reason: 'circuit_open' }],
      });
    });
    await renderBar();
    expect(barText()).toContain('降级');
  });
});