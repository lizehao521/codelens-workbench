// Icon - 图标包装组件
// 统一 Lucide 图标尺寸、颜色、无障碍属性

import { forwardRef, type HTMLAttributes, type SVGAttributes } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps, ComponentSize, ComponentTone } from '../types';

/** 支持的图标尺寸（对齐 Design Tokens 16/20/24 三档） */
export type IconSize = 16 | 20 | 24 | ComponentSize | number;

/** 预设图标语义尺寸映射 */
const SIZE_MAP: Record<Exclude<ComponentSize, 'xl'> | 'icon-sm' | 'icon-md' | 'icon-lg', number> = {
  xs: 12,
  sm: 14,
  md: 16,
  lg: 20,
  'icon-sm': 16,
  'icon-md': 20,
  'icon-lg': 24,
};

export interface IconProps extends BaseComponentProps {
  /** Lucide 图标组件 */
  icon: React.ComponentType<SVGAttributes<SVGSVGElement>> | React.ReactElement<SVGAttributes<SVGSVGElement>>;
  /** 尺寸：数值(px) 或预设尺寸键 */
  size?: IconSize | 'icon-sm' | 'icon-md' | 'icon-lg';
  /** 颜色语义 */
  tone?: ComponentTone | 'primary' | 'secondary' | 'tertiary' | 'on-accent' | 'inherit';
  /** 是否旋转动画（用于 loading） */
  spin?: boolean;
  /** 是否脉冲动画 */
  pulse?: boolean;
  /** 自定义类名 */
  className?: string;
  /** 无障碍标签（装饰性图标可省略） */
  'aria-label'?: string;
  /** 是否为装饰性图标（隐藏于屏幕阅读器） */
  decorative?: boolean;
  /** 标题（hover tooltip） */
  title?: string;
}

const COLOR_CLASS_MAP: Record<ComponentTone | 'primary' | 'secondary' | 'tertiary' | 'on-accent' | 'inherit', string> = {
  default: 'text-text-primary',
  primary: 'text-text-primary',
  secondary: 'text-text-secondary',
  tertiary: 'text-text-tertiary',
  'on-accent': 'text-text-on-accent',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  accent: 'text-accent',
  muted: 'text-text-tertiary',
  inherit: 'text-inherit',
};

export const Icon = forwardRef<SVGSVGElement, IconProps>(
  ({
    icon,
    size = 'icon-md',
    tone = 'primary',
    spin = false,
    pulse = false,
    className,
    'aria-label': ariaLabel,
    decorative = false,
    title,
    testId,
    ...rest
  }, ref) => {
    // 解析尺寸
    let sizePx: number;
    if (typeof size === 'number') {
      sizePx = size;
    } else if (SIZE_MAP[size]) {
      sizePx = SIZE_MAP[size];
    } else {
      sizePx = 20;
    }

    const classes: string[] = [
      'inline-flex',
      'shrink-0',
      COLOR_CLASS_MAP[tone] || 'text-text-primary',
      spin && 'animate-spin',
      pulse && 'animate-pulse',
    ].filter(Boolean);

    // 处理图标组件 vs 元素
    const IconComponent = typeof icon === 'function' ? icon : 'svg';

    const iconProps: SVGAttributes<SVGSVGElement> = {
      ref,
      className: cn(classes.join(' '), className),
      width: sizePx,
      height: sizePx,
      'aria-hidden': decorative || !ariaLabel,
      'aria-label': ariaLabel,
      role: decorative || !ariaLabel ? undefined : 'img',
      ...rest,
    };

    if (title) {
      return (
        <IconComponent {...iconProps} data-testid={testId}>
          <title>{title}</title>
          {typeof icon !== 'function' && icon.props?.children}
        </IconComponent>
      );
    }

    return (
      <IconComponent {...iconProps} data-testid={testId}>
        {typeof icon !== 'function' && icon.props?.children}
      </IconComponent>
    );
  }
);

Icon.displayName = 'Icon';

/** 创建固定尺寸的 Icon 组件工厂 */
export function createIconFactory(defaultSize: IconSize = 'icon-md') {
  return forwardRef<SVGSVGElement, Omit<IconProps, 'size'>>(
    ({ icon, tone = 'primary', spin = false, pulse = false, className, 'aria-label': ariaLabel, decorative = false, title, testId, ...rest }, ref) => (
      <Icon
        ref={ref}
        icon={icon}
        size={defaultSize}
        tone={tone}
        spin={spin}
        pulse={pulse}
        className={className}
        aria-label={ariaLabel}
        decorative={decorative}
        title={title}
        testId={testId}
        {...rest}
      />
    )
  );
}

// 预设尺寸工厂
export const Icon16 = createIconFactory(16);
export const Icon20 = createIconFactory(20);
export const Icon24 = createIconFactory(24);
export const Icon14 = createIconFactory(14);
export const Icon12 = createIconFactory(12);

Icon16.displayName = 'Icon16';
Icon20.displayName = 'Icon20';
Icon24.displayName = 'Icon24';
Icon14.displayName = 'Icon14';
Icon12.displayName = 'Icon12';

export type { IconProps };