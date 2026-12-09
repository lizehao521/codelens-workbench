// useFocusTrap - 焦点圈禁 Hook
// 用于 Modal、Dialog、Drawer 等需要焦点管理的组件

import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  'details > summary:first-of-type',
].join(', ');

export interface UseFocusTrapOptions {
  /** 是否启用 */
  enabled?: boolean;
  /** 是否在挂载时自动聚焦第一个元素 */
  autoFocus?: boolean;
  /** 是否在卸载时恢复焦点 */
  restoreFocus?: boolean;
  /** 点击外部是否关闭（需配合 useClickOutside） */
  clickOutsideDeactivates?: boolean;
  /** ESC 键是否关闭 */
  escapeDeactivates?: boolean;
  /** 容器选择器（用于嵌套焦点陷阱） */
  container?: RefObject<HTMLElement>;
  /** 允许的外部聚焦元素 */
  allowOutsideClick?: (event: MouseEvent) => boolean;
}

export function useFocusTrap(
  elementRef: RefObject<HTMLElement>,
  options: UseFocusTrapOptions = {}
) {
  const {
    enabled = true,
    autoFocus = true,
    restoreFocus = true,
    clickOutsideDeactivates = false,
    escapeDeactivates = true,
    allowOutsideClick,
  } = options;

  const previouslyFocusedElement = useRef<HTMLElement | null>(null);
  const isActive = useRef(false);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  // 获取可聚焦元素
  const getFocusableElements = (container: HTMLElement): HTMLElement[] => {
    return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      .filter(el => {
        // 过滤掉隐藏、禁用、aria-hidden 的元素
        if (el.hasAttribute('disabled')) return false;
        if (el.getAttribute('aria-hidden') === 'true') return false;
        if (el.style.display === 'none') return false;
        if (el.style.visibility === 'hidden') return false;
        // 检查是否在视口内
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });
  };

  // 聚焦第一个元素
  const focusFirstElement = (container: HTMLElement) => {
    const elements = getFocusableElements(container);
    if (elements.length > 0) {
      elements[0].focus();
      return true;
    }
    return false;
  };

  // 聚焦最后一个元素
  const focusLastElement = (container: HTMLElement) => {
    const elements = getFocusableElements(container);
    if (elements.length > 0) {
      elements[elements.length - 1].focus();
      return true;
    }
    return false;
  };

  // 处理 Tab 键循环
  const handleKeyDown = (event: KeyboardEvent) => {
    if (!enabled || !isActive.current) return;
    if (event.key !== 'Tab') return;

    const container = options.container?.current || elementRef.current;
    if (!container) return;

    const focusableElements = getFocusableElements(container);
    if (focusableElements.length === 0) return;

    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];
    const activeElement = document.activeElement;

    if (event.shiftKey) {
      // Shift + Tab: 向后循环
      if (activeElement === firstElement || !container.contains(activeElement)) {
        event.preventDefault();
        lastElement.focus();
      }
    } else {
      // Tab: 向前循环
      if (activeElement === lastElement || !container.contains(activeElement)) {
        event.preventDefault();
        firstElement.focus();
      }
    }
  };

  // 处理 ESC 键
  const handleEscape = (event: KeyboardEvent) => {
    if (!enabled || !isActive.current) return;
    if (event.key === 'Escape' && escapeDeactivates) {
      event.preventDefault();
      event.stopPropagation();
      // 触发关闭逻辑（由父组件通过 onClose 处理）
      const closeEvent = new CustomEvent('focus-trap:escape', { bubbles: true });
      container?.dispatchEvent(closeEvent);
    }
  };

  // 处理点击外部
  const handleClickOutside = (event: MouseEvent) => {
    if (!enabled || !isActive.current) return;
    if (!clickOutsideDeactivates) return;

    const container = options.container?.current || elementRef.current;
    if (!container) return;

    // 检查点击是否在容器内
    if (container.contains(event.target as Node)) return;

    // 检查允许外部点击的回调
    if (allowOutsideClick && allowOutsideClick(event)) return;

    // 触发关闭逻辑
    const closeEvent = new CustomEvent('focus-trap:outside-click', { bubbles: true });
    container.dispatchEvent(closeEvent);
  };

  // 激活焦点陷阱
  const activate = () => {
    if (isActive.current) return;
    
    const container = options.container?.current || elementRef.current;
    if (!container) return;

    // 保存当前聚焦元素
    if (restoreFocus) {
      previouslyFocusedElement.current = document.activeElement as HTMLElement;
    }

    isActive.current = true;

    // 自动聚焦第一个元素
    if (autoFocus) {
      // 使用 setTimeout 确保 DOM 已就绪
      setTimeout(() => {
        focusFirstElement(container);
      }, 0);
    }

    // 添加事件监听
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('keydown', handleEscape, true);
    if (clickOutsideDeactivates) {
      document.addEventListener('mousedown', handleClickOutside, true);
    }

    // 设置 aria-modal
    container.setAttribute('aria-modal', 'true');
  };

  // 失活焦点陷阱
  const deactivate = () => {
    if (!isActive.current) return;

    isActive.current = false;

    // 移除事件监听
    document.removeEventListener('keydown', handleKeyDown, true);
    document.removeEventListener('keydown', handleEscape, true);
    if (clickOutsideDeactivates) {
      document.removeEventListener('mousedown', handleClickOutside, true);
    }

    // 恢复焦点
    if (restoreFocus && previouslyFocusedElement.current) {
      const element = previouslyFocusedElement.current;
      if (element.isConnected) {
        setTimeout(() => element.focus(), 0);
      }
      previouslyFocusedElement.current = null;
    }

    // 移除 aria-modal
    const container = options.container?.current || elementRef.current;
    container?.removeAttribute('aria-modal');
  };

  // React 生命周期
  useEffect(() => {
    if (enabled) {
      activate();
    }
    return () => {
      deactivate();
    };
  }, [enabled]);

  // 当容器变化时重新激活
  useEffect(() => {
    if (enabled && isActive.current) {
      deactivate();
      activate();
    }
  }, [options.container]);

  return {
    activate,
    deactivate,
    isActive: isActive.current,
  };
}

// 导出类型
export type { UseFocusTrapOptions };