/**
 * C 刀 · 成本三列（4.9）：
 *  1. 无槽位且无执行用量时不渲染任何行（与改造前一致）；
 *  2. 无槽位但有执行用量时退化为原单行 Token；
 *  3. 有槽位时展开三列，缺列显示「未调用」而不阻塞其他列；
 *  4. 思考槽降级时该列带降级徽标。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SlotCostTable } from '../src/components/product/SlotCostTable';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

type Props = Parameters<typeof SlotCostTable>[0];

async function renderTable(props: Props): Promise<void> {
  await act(async () => {
    root.render(createElement(SlotCostTable, props));
  });
}

describe('SlotCostTable · 单槽退化与三列展开', () => {
  it('无槽位且无执行用量：整行不渲染', async () => {
    await renderTable({});
    expect(container.textContent).toBe('');
  });

  it('无槽位有执行用量：退化为单行 Token', async () => {
    await renderTable({ executor: { promptTokens: 1200, completionTokens: 340 } });
    expect(container.querySelector('[data-testid="slot-cost-table"]')).toBeNull();
    expect(container.textContent).toContain('Token');
    expect(container.textContent).toContain('1.2k 入');
  });

  it('有思考槽时展开三列，执行列为「未调用」但不影响其他列', async () => {
    await renderTable({
      reasoner: { promptTokens: 800, completionTokens: 120, calls: 1, durationMs: 900, degraded: false },
    });
    expect(container.querySelector('[data-testid="slot-cost-table"]')).not.toBeNull();
    const text = container.textContent ?? '';
    expect(text).toContain('修饰');
    expect(text).toContain('思考');
    expect(text).toContain('执行');
    expect(text).toContain('未调用');
    expect(text).toContain('800 入');
  });

  it('思考槽降级时该列带降级徽标', async () => {
    await renderTable({
      reasoner: { promptTokens: 0, completionTokens: 0, calls: 0, durationMs: 0, degraded: true },
    });
    expect(container.textContent).toContain('降级');
  });
});