import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { fireEvent } from '@testing-library/react';
import { AgentInput } from '../src/components/product/AgentInput';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('AgentInput 状态同步', () => {
  it('使用 fireEvent.change 正确触发 React 状态更新', () => {
    const onSend = vi.fn();
    act(() => root.render(createElement(AgentInput, { onSend, onStop: vi.fn(), streaming: false })));
    
    const textarea = container.querySelector('textarea')!;
    const sendButton = container.querySelector('button[aria-label="发送任务"]') as HTMLButtonElement;
    
    // 初始状态：发送按钮禁用
    expect(sendButton.disabled).toBe(true);
    
    // 使用 testing-library 的 fireEvent 正确触发 React 合成事件
    act(() => {
      fireEvent.change(textarea, { target: { value: '测试输入内容' } });
    });
    
    // 期望：发送按钮应该启用
    expect(textarea.value).toBe('测试输入内容');
    expect(sendButton.disabled).toBe(false);
    
    // 点击发送按钮应该调用 onSend
    act(() => fireEvent.click(sendButton));
    expect(onSend).toHaveBeenCalledWith('测试输入内容');
  });
  
  it('fireEvent.input 也能正确触发状态更新', () => {
    const onSend = vi.fn();
    act(() => root.render(createElement(AgentInput, { onSend, onStop: vi.fn(), streaming: false })));
    
    const textarea = container.querySelector('textarea')!;
    const sendButton = container.querySelector('button[aria-label="发送任务"]') as HTMLButtonElement;
    
    expect(sendButton.disabled).toBe(true);
    
    // fireEvent.input 同样有效
    act(() => {
      fireEvent.input(textarea, { target: { value: 'input 事件测试' } });
    });
    
    expect(textarea.value).toBe('input 事件测试');
    expect(sendButton.disabled).toBe(false);
  });
  
  it('直接设置 DOM value 不触发 React 状态（记录当前限制）', () => {
    const onSend = vi.fn();
    act(() => root.render(createElement(AgentInput, { onSend, onStop: vi.fn(), streaming: false })));
    
    const textarea = container.querySelector('textarea')!;
    const sendButton = container.querySelector('button[aria-label="发送任务"]') as HTMLButtonElement;
    
    // 直接设置 value + 派发原生 input 事件 - 这在 jsdom 中不会触发 React 状态
    act(() => {
      textarea.value = '原生事件';
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    
    // 当前行为：React 状态未更新，发送按钮仍禁用
    // 这是 jsdom + React 18 的已知限制，测试应使用 fireEvent 或 userEvent
    expect(sendButton.disabled).toBe(true);
    // 注意：DOM 值变了但 React 内部状态没变，所以 textarea.value 显示的是 DOM 值
    // 但 React 认为值还是空字符串
  });
});