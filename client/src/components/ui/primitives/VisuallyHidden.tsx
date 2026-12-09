// VisuallyHidden - 仅屏幕阅读器可见的内容
// 用于无障碍：隐藏视觉但保留语义

import { forwardRef, type HTMLAttributes } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps } from '../types';

export interface VisuallyHiddenProps extends BaseComponentProps {
  /** 渲染标签 */
  as?: keyof JSX.IntrinsicElements;
}

export const VisuallyHidden = forwardRef<HTMLElement, VisuallyHiddenProps>(
  ({ as: Component = 'span', className, testId, children, ...rest }, ref) => (
    <Component
      ref={ref}
      className={cn(
        'absolute',
        'w-px',
        'h-px',
        'p-0',
        '-m-px',
        'overflow-hidden',
        'whitespace-nowrap',
        'border-0',
        '[clip:rect(0,0,0,0)]',
        className
      )}
      data-testid={testId}
      {...rest}
    >
      {children}
    </Component>
  )
);

VisuallyHidden.displayName = 'VisuallyHidden';

/** Focus 时显示的隐藏内容（跳转链接等） */
export interface FocusVisibleProps extends BaseComponentProps {
  as?: keyof JSX.IntrinsicElements;
}

export const FocusVisible = forwardRef<HTMLElement, FocusVisibleProps>(
  ({ as: Component = 'span', className, testId, children, ...rest }, ref) => (
    <Component
      ref={ref}
      className={cn(
        'absolute',
        'w-px',
        'h-px',
        'p-0',
        '-m-px',
        'overflow-hidden',
        'whitespace-nowrap',
        'border-0',
        '[clip:rect(0,0,0,0)]',
        'focus-visible:static',
        'focus-visible:w-auto',
        'focus-visible:h-auto',
        'focus-visible:p-2',
        'focus-visible:m-0',
        'focus-visible:overflow-visible',
        'focus-visible:whitespace-normal',
        'focus-visible:[clip:auto]',
        'focus-visible:bg-bg-primary',
        'focus-visible:text-text-primary',
        'focus-visible:rounded-md',
        'focus-visible:shadow-overlay',
        'focus-visible:z-[var(--c-z-toast)]',
        className
      )}
      data-testid={testId}
      {...rest}
    >
      {children}
    </Component>
  )
);

FocusVisible.displayName = 'FocusVisible';

export type { VisuallyHiddenProps, FocusVisibleProps };