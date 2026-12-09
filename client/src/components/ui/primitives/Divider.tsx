// Divider - 分割线组件
// 语义化 hr，支持水平/垂直、虚线、带文本

import { forwardRef, type HTMLAttributes } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps, ComponentTone } from '../types';

export interface DividerProps extends BaseComponentProps {
  /** 方向 */
  orientation?: 'horizontal' | 'vertical';
  /** 线型 */
  variant?: 'solid' | 'dashed' | 'dotted';
  /** 颜色语义 */
  tone?: ComponentTone;
  /** 是否带文本标签 */
  label?: React.ReactNode;
  /** 标签位置 */
  labelPosition?: 'start' | 'center' | 'end';
  /** 标签与线的间距 */
  labelGap?: number;
  /** 线条粗细 */
  thickness?: 1 | 2 | 3;
  /** 长度（垂直模式下为高度） */
  length?: string | number;
}

const TONE_CLASS_MAP: Record<ComponentTone, string> = {
  default: 'border-border',
  success: 'border-success',
  warning: 'border-warning',
  danger: 'border-danger',
  accent: 'border-accent',
  muted: 'border-border-subtle',
};

const VARIANT_CLASS_MAP: Record<string, string> = {
  solid: 'border-solid',
  dashed: 'border-dashed',
  dotted: 'border-dotted',
};

export const Divider = forwardRef<HTMLHRElement, DividerProps>(
  ({
    orientation = 'horizontal',
    variant = 'solid',
    tone = 'default',
    label,
    labelPosition = 'center',
    labelGap = 12,
    thickness = 1,
    length,
    className,
    testId,
    ...rest
  }, ref) => {
    if (label) {
      // 带标签的分割线：使用 flex 布局
      const isVertical = orientation === 'vertical';
      
      return (
        <div
          ref={ref}
          className={cn(
            'flex items-center gap-2',
            isVertical ? 'flex-col' : 'flex-row',
            className
          )}
          data-testid={testId}
          role="separator"
          aria-orientation={orientation}
          {...rest}
        >
          {labelPosition !== 'end' && (
            <div
              className={cn(
                'flex-1 border-t',
                isVertical ? 'border-l' : 'border-t',
                'w-full',
                VARIANT_CLASS_MAP[variant],
                TONE_CLASS_MAP[tone],
                `border-[${thickness}px]`
              )}
            />
          )}
          <span className={cn(
            'shrink-0 px-2 text-xs text-text-tertiary',
            isVertical ? 'rotate-90 origin-center' : '',
            labelPosition === 'start' && !isVertical && 'ml-0',
            labelPosition === 'end' && !isVertical && 'mr-0'
          )}>
            {label}
          </span>
          {labelPosition !== 'start' && (
            <div
              className={cn(
                'flex-1 border-t',
                isVertical ? 'border-l' : 'border-t',
                'w-full',
                VARIANT_CLASS_MAP[variant],
                TONE_CLASS_MAP[tone],
                `border-[${thickness}px]`
              )}
            />
          )}
        </div>
      );
    }

    // 简单分割线
    const isVertical = orientation === 'vertical';
    const baseClasses = [
      VARIANT_CLASS_MAP[variant],
      TONE_CLASS_MAP[tone],
      `border-[${thickness}px]`,
      isVertical ? 'h-full w-0' : 'w-full h-0',
    ];

    if (length !== undefined) {
      baseClasses.push(isVertical ? `h-[${length}px]` : `w-[${length}px]`);
    }

    return (
      <hr
        ref={ref}
        className={cn(baseClasses.join(' '), className)}
        data-testid={testId}
        role="separator"
        aria-orientation={orientation}
        {...rest}
      />
    );
  }
);

Divider.displayName = 'Divider';

export type { DividerProps };