// Button - 主交互按钮组件
// 设计原则：零裸色值、Design Tokens 优先、完整无障碍、多变体支持

import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps, ComponentVariant, ComponentSize, IconPosition, LoadingProps, DisabledProps, InteractiveComponentProps } from '../types';
import { Icon20 } from '../../primitives/Icon';
import { Loader } from 'lucide-react';

export interface ButtonProps extends BaseComponentProps, LoadingProps, DisabledProps {
  /** 按钮变体 */
  variant?: ComponentVariant;
  /** 尺寸 */
  size?: ComponentSize;
  /** 图标 */
  icon?: React.ReactNode;
  /** 图标位置 */
  iconPosition?: IconPosition;
  /** 全宽 */
  fullWidth?: boolean;
  /** 圆角大小 */
  radius?: 'none' | 'sm' | 'md' | 'lg' | 'full';
  /** 原生 type */
  type?: 'button' | 'submit' | 'reset';
  /** 防抖点击（防止重复提交） */
  debounce?: number;
  /** 点击处理 */
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
}

const SIZE_CLASSES: Record<ComponentSize, string> = {
  xs: 'h-5 px-2 text-[11px] gap-1',
  sm: 'h-7 px-2.5 text-xs gap-1.5',
  md: 'h-9 px-3 text-sm gap-1.5',
  lg: 'h-11 px-4 text-base gap-2',
  xl: 'h-13 px-6 text-lg gap-2.5',
};

const VARIANT_CLASSES: Record<ComponentVariant, string> = {
  primary: 'bg-accent text-text-on-accent border-accent hover:bg-accent-hover active:bg-accent-active',
  secondary: 'bg-transparent text-text-primary border-border hover:bg-bg-tertiary active:bg-bg-inset',
  ghost: 'bg-transparent text-text-primary border-transparent hover:bg-bg-tertiary active:bg-bg-inset',
  danger: 'bg-transparent text-danger border-danger hover:bg-danger-subtle active:bg-danger-subtle/50',
  soft: 'bg-accent-subtle text-accent border-transparent hover:bg-accent-hover/80 active:bg-accent-active/80',
  outline: 'bg-transparent text-text-primary border-border hover:bg-bg-tertiary active:bg-bg-inset',
};

const RADIUS_CLASSES: Record<string, string> = {
  none: 'rounded-none',
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  full: 'rounded-full',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({
    variant = 'primary',
    size = 'md',
    loading = false,
    icon,
    iconPosition = 'start',
    fullWidth = false,
    radius = 'md',
    type = 'button',
    debounce,
    className,
    disabled,
    testId,
    onClick,
    children,
    ...rest
  }, ref) => {
    const isDisabled = disabled || loading;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
      if (isDisabled) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      
      if (debounce && debounce > 0) {
        if (debounceTimer) {
          event.preventDefault();
          return;
        }
        debounceTimer = setTimeout(() => {
          debounceTimer = null;
        }, debounce);
      }
      
      onClick?.(event);
    };

    const baseClasses = [
      'inline-flex items-center justify-center font-medium',
      'transition-colors duration-150 ease-standard',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg-primary',
      'disabled:pointer-events-none disabled:opacity-40',
      'active:scale-[0.98]',
      SIZE_CLASSES[size],
      VARIANT_CLASSES[variant],
      RADIUS_CLASSES[radius],
      fullWidth && 'w-full',
    ].filter(Boolean);

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        className={cn(baseClasses.join(' '), className)}
        data-testid={testId}
        onClick={handleClick}
        {...rest}
      >
        {loading ? (
          <Loader size={size === 'xs' ? 12 : size === 'sm' ? 14 : size === 'md' ? 16 : size === 'lg' ? 20 : 24} className="animate-spin shrink-0" aria-hidden="true" />
        ) : icon && iconPosition === 'start' ? (
          <span className="shrink-0" aria-hidden="true">{icon}</span>
        ) : null}
        <span className={cn('truncate', loading && 'opacity-75')}>{children}</span>
        {icon && iconPosition === 'end' && !loading && (
          <span className="shrink-0" aria-hidden="true">{icon}</span>
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';

/** IconButton - 仅图标按钮（复用 common/IconButton 逻辑，增强 API） */
export interface IconButtonProps extends BaseComponentProps, LoadingProps, DisabledProps {
  /** 图标元素 */
  icon: React.ReactNode;
  /** 尺寸：16/20/24 三档 */
  size?: 16 | 20 | 24;
  /** 无障碍标签（必填） */
  label: string;
  /** 变体 */
  variant?: 'ghost' | 'danger' | 'primary' | 'soft';
  /** 是否常驻可见（默认 hover 显现） */
  alwaysVisible?: boolean;
  /** 原生 type */
  type?: 'button' | 'submit' | 'reset';
  /** 点击处理 */
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
}

const ICON_SIZE_CLASSES: Record<16 | 20 | 24, string> = {
  16: 'h-7 w-7',
  20: 'h-9 w-9',
  24: 'h-11 w-11',
};

const ICON_VARIANT_CLASSES: Record<string, string> = {
  ghost: 'text-text-secondary hover:bg-bg-tertiary hover:text-text-primary',
  danger: 'text-text-secondary hover:bg-danger-subtle hover:text-danger',
  primary: 'text-text-on-accent bg-accent hover:bg-accent-hover',
  soft: 'text-accent bg-accent-subtle hover:bg-accent-hover/80',
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({
    icon,
    size = 20,
    label,
    variant = 'ghost',
    alwaysVisible = false,
    type = 'button',
    loading = false,
    className,
    disabled,
    testId,
    onClick,
    ...rest
  }, ref) => {
    const isDisabled = disabled || loading;

    const baseClasses = [
      'inline-flex items-center justify-center rounded-md',
      'transition-colors duration-150 ease-standard',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg-primary',
      'disabled:pointer-events-none disabled:opacity-30',
      ICON_SIZE_CLASSES[size],
      ICON_VARIANT_CLASSES[variant],
      alwaysVisible ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
    ].filter(Boolean);

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-label={label}
        title={label}
        className={cn(baseClasses.join(' '), className)}
        data-testid={testId}
        onClick={onClick}
        {...rest}
      >
        {loading ? (
          <Loader size={size === 16 ? 12 : size === 20 ? 16 : 20} className="animate-spin" aria-hidden="true" />
        ) : (
          icon
        )}
      </button>
    );
  }
);

IconButton.displayName = 'IconButton';

export type { ButtonProps, IconButtonProps };