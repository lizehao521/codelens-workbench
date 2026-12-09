// useClickOutside - 点击外部关闭 Hook
// 用于 Dropdown、Popover、Tooltip 等需要点击外部关闭的组件

import { useEffect, useRef, type RefObject } from 'react';

export interface UseClickOutsideOptions {
  /** 是否启用 */
  enabled?: boolean;
  /** 鼠标按键触发：'mousedown' | 'mouseup' | 'click' */
  trigger?: 'mousedown' | 'mouseup' | 'click';
  /** 忽略的元素（点击这些元素不触发关闭） */
  ignoreRefs?: RefObject<HTMLElement>[];
  /** 自定义判断是否应关闭 */
  shouldClose?: (event: MouseEvent | TouchEvent) => boolean;
}

export function useClickOutside(
  elementRef: RefObject<HTMLElement>,
  onClose: () => void,
  options: UseClickOutsideOptions = {}
) {
  const {
    enabled = true,
    trigger = 'mousedown',
    ignoreRefs = [],
    shouldClose,
  } = options;

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!enabled) return;

    const handleEvent = (event: MouseEvent | TouchEvent) => {
      const element = elementRef.current;
      if (!element) return;

      // 点击在元素内部，不关闭
      if (element.contains(event.target as Node)) return;

      // 点击在忽略元素内部，不关闭
      for (const ignoreRef of ignoreRefs) {
        if (ignoreRef.current && ignoreRef.current.contains(event.target as Node)) {
          return;
        }
      }

      // 自定义判断
      if (shouldClose && !shouldClose(event)) return;

      // 触发关闭
      onCloseRef.current();
    };

    document.addEventListener(trigger, handleEvent, true);
    return () => document.removeEventListener(trigger, handleEvent, true);
  }, [enabled, trigger, ignoreRefs, shouldClose, elementRef]);
}

// 批量版本：同时监听多个元素的外部点击
export function useMultipleClickOutside(
  refs: RefObject<HTMLElement>[],
  onClose: () => void,
  options: UseClickOutsideOptions = {}
) {
  const { enabled = true, trigger = 'mousedown', shouldClose } = options;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!enabled) return;

    const handleEvent = (event: MouseEvent | TouchEvent) => {
      // 检查是否点击在任何一个元素内部
      const clickedInside = refs.some(ref => ref.current && ref.current.contains(event.target as Node));
      if (clickedInside) return;

      if (shouldClose && !shouldClose(event)) return;

      onCloseRef.current();
    };

    document.addEventListener(trigger, handleEvent, true);
    return () => document.removeEventListener(trigger, handleEvent, true);
  }, [enabled, trigger, refs, shouldClose]);
}

export type UseClickOutsideOptions = {
  /** 是否启用 */
  enabled?: boolean;
  /** 鼠标按键触发：'mousedown' | 'mouseup' | 'click' */
  trigger?: 'mousedown' | 'mouseup' | 'click';
  /** 忽略的元素（点击这些元素不触发关闭） */
  ignoreRefs?: RefObject<HTMLElement>[];
  /** 自定义判断是否应关闭 */
  shouldClose?: (event: MouseEvent | TouchEvent) => boolean;
};