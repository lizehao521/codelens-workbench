// Badge / Tag - 徽章组件
// 设计原则：零裸色值、Design Tokens 优先、完整无障碍

import { forwardRef, type HTMLAttributes } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps } from '../types';

export type BadgeVariant = 'default' | 'success' | 'warning' | 'danger' | 'info';
export type BadgeTone = 'filled' | 'outline' | 'ghost';

export interface BadgeProps extends BaseComponentProps {
  variant?: BadgeVariant;
  tone?: BadgeTone;
  size?: 'sm' | 'md' | 'lg';
  isPill?: boolean;
}

const TONE_VARIANT_CLASSES: Record<BadgeTone, Record<BadgeVariant, string>> = {
  default: {
    filled: 'bg-text-primary text-text-on-accent',
    outline: 'border border-input text-text-primary bg-transparent',
    ghost: 'bg-transparent text-text-secondary',
  },
  success: {
    filled: 'bg-success text-text-on-accent',
    outline: 'border-success text-success bg-success-subtle',
    ghost: 'bg-transparent text-success',
  },
  warning: {
    filled: 'bg-warning text-text-on-accent',
    outline: 'border-warning text-warning border-warning-subtle',
    ghost: 'bg-transparent text-warning',
  },
  danger: {
    filled: 'bg-danger text-white',
    outline: 'border-danger text-danger border-danger-subtle',
    ghost: 'bg-transparent text-danger',
  },
  info: {
    filled: 'bg-info text-text-on-accent',
    outline: 'border-info text-info border-info-subtle',
    ghost: 'bg-transparent text-info',
  },
};

const SIZE_CLASSES: Record<string, string> = {
  sm: 'text-[10px] px-1.5 py-0.5',
  md: 'text-sm px-2 py-0.5',
  lg: 'text-base px-2.5 py-1.5',
};

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(
  ({ variant = 'default', tone = 'filled', size = 'md', isPill = false, className, children, ...rest }, ref) => {
    const classes = cn(
      'inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium capitalize rounded-full border',
      TONE_VARIANT_CLASSES[tone][variant],
      SIZE_CLASSES[size],
      isPill && 'rounded-full',
      className,
    );

    return (
      <span ref={ref} className={classes} {...rest}>
        {children}
      </span>
    );
  }
);

Badge.displayName = 'Badge';

export type { BadgeVariant, BadgeTone };