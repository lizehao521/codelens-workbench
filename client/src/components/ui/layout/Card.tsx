// Card / Flex / Grid / Container / ScrollArea / Separator - 布局组件
// 设计原则：零裸色值、Design Tokens 优先、完整无障碍、响应式支持

import { forwardRef, type HTMLAttributes } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps, ComponentSize, RadiusSize, ShadowLevel } from '../types';

// ============================================================
// Card
// ============================================================

export interface CardProps extends BaseComponentProps {
  /** 变体 */
  variant?: 'default' | 'bordered' | 'elevated' | 'glass';
  /** 内边距 */
  padding?: ComponentSize | 'none';
  /** 悬停效果 */
  hoverable?: boolean;
  /** 圆角 */
  radius?: RadiusSize;
  /** 阴影 */
  shadow?: ShadowLevel;
}

const PADDING_CLASSES: Record<string, string> = {
  none: 'p-0',
  xs: 'p-2',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-6',
  xl: 'p-8',
};

const RADIUS_CLASSES: Record<RadiusSize, string> = {
  none: 'rounded-none',
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  full: 'rounded-full',
};

const SHADOW_CLASSES: Record<ShadowLevel, string> = {
  none: '',
  overlay: 'shadow-overlay',
  drag: 'shadow-drag',
};

const VARIANT_CLASSES: Record<string, string> = {
  default: 'bg-bg-secondary border border-border',
  bordered: 'bg-bg-secondary border border-border',
  elevated: 'bg-bg-secondary border border-border-subtle',
  glass: 'app-glass border border-border-subtle app-edge',
};

export const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ variant = 'default', padding = 'md', hoverable = false, radius = 'md', shadow = 'none', className, children, testId, ...rest }, ref) => (
    <div
      ref={ref}
      className={cn(
        'transition-all duration-150 ease-standard',
        VARIANT_CLASSES[variant],
        PADDING_CLASSES[padding],
        RADIUS_CLASSES[radius],
        SHADOW_CLASSES[shadow],
        hoverable && 'hover:shadow-drag hover:border-accent/30 cursor-pointer',
        className
      )}
      data-testid={testId}
      {...rest}
    >
      {children}
    </div>
  )
);

Card.displayName = 'Card';

// Card 子组件
export const CardHeader = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, children, testId, ...rest }, ref) => (
    <div ref={ref} className={cn('mb-4', className)} data-testid={testId} {...rest}>{children}</div>
  )
);
CardHeader.displayName = 'CardHeader';

export const CardContent = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, children, testId, ...rest }, ref) => (
    <div ref={ref} className={cn('', className)} data-testid={testId} {...rest}>{children}</div>
  )
);
CardContent.displayName = 'CardContent';

export const CardFooter = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, children, testId, ...rest }, ref) => (
    <div ref={ref} className={cn('mt-4 flex items-center gap-2', className)} data-testid={testId} {...rest}>{children}</div>
  )
);
CardFooter.displayName = 'CardFooter';

// ============================================================
// Flex
// ============================================================

export interface FlexProps extends BaseComponentProps {
  /** Flex 方向 */
  direction?: 'row' | 'col' | 'row-reverse' | 'col-reverse';
  /** 主轴对齐 */
  justify?: 'start' | 'center' | 'end' | 'between' | 'around' | 'evenly';
  /** 交叉轴对齐 */
  align?: 'start' | 'center' | 'end' | 'stretch' | 'baseline';
  /** 间距 */
  gap?: ComponentSize | number | string;
  /** 换行 */
  wrap?: boolean;
  /** 反向 */
  reverse?: boolean;
  /** 子元素均分宽度 */
  equalWidth?: boolean;
}

const DIRECTION_CLASSES: Record<string, string> = {
  row: 'flex-row',
  col: 'flex-col',
  'row-reverse': 'flex-row-reverse',
  'col-reverse': 'flex-col-reverse',
};

const JUSTIFY_CLASSES: Record<string, string> = {
  start: 'justify-start',
  center: 'justify-center',
  end: 'justify-end',
  between: 'justify-between',
  around: 'justify-around',
  evenly: 'justify-evenly',
};

const ALIGN_CLASSES: Record<string, string> = {
  start: 'items-start',
  center: 'items-center',
  end: 'items-end',
  stretch: 'items-stretch',
  baseline: 'items-baseline',
};

const GAP_CLASSES: Record<ComponentSize, string> = {
  xs: 'gap-1',
  sm: 'gap-2',
  md: 'gap-4',
  lg: 'gap-6',
  xl: 'gap-8',
};

export function Flex({ direction = 'row', justify = 'start', align = 'stretch', gap, wrap = false, reverse = false, equalWidth = false, className, testId, children, ...rest }: FlexProps) {
  const gapClass = gap ? (typeof gap === 'string' || typeof gap === 'number' ? `gap-[${gap}]` : GAP_CLASSES[gap]) : '';

  return (
    <div
      className={cn(
        'flex',
        DIRECTION_CLASSES[direction],
        JUSTIFY_CLASSES[justify],
        ALIGN_CLASSES[align],
        gapClass,
        wrap && 'flex-wrap',
        reverse && 'flex-row-reverse',
        equalWidth && '> *:not(:first-child)',
        className
      )}
      data-testid={testId}
      {...rest}
    >
      {React.Children.map(children, child => 
        React.isValidElement(child) && equalWidth 
          ? React.cloneElement(child, { className: cn('flex-1 min-w-0', child.props.className) })
          : child
      )}
    </div>
  );
}

Flex.displayName = 'Flex';

// ============================================================
// Grid
// ============================================================

export interface GridProps extends BaseComponentProps {
  /** 列数 */
  columns?: number | { base: number; sm?: number; md?: number; lg?: number; xl?: number };
  /** 行间距 */
  rowGap?: ComponentSize | number | string;
  /** 列间距 */
  colGap?: ComponentSize | number | string;
  /** 间距 */
  gap?: ComponentSize | number | string;
  /** 自动流 */
  autoFlow?: 'row' | 'col' | 'dense' | 'row-dense' | 'col-dense';
}

const COLUMNS_CLASSES: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
  6: 'grid-cols-6',
  12: 'grid-cols-12',
};

function getResponsiveColumns(columns: GridProps['columns']): string {
  if (!columns) return 'grid-cols-1';
  if (typeof columns === 'number') return COLUMNS_CLASSES[columns] || `grid-cols-${columns}`;
  
  const parts: string[] = [];
  if (columns.base) parts.push(COLUMNS_CLASSES[columns.base] || `grid-cols-${columns.base}`);
  if (columns.sm) parts.push(`sm:${COLUMNS_CLASSES[columns.sm] || `grid-cols-${columns.sm}`}`);
  if (columns.md) parts.push(`md:${COLUMNS_CLASSES[columns.md] || `grid-cols-${columns.md}`}`);
  if (columns.lg) parts.push(`lg:${COLUMNS_CLASSES[columns.lg] || `grid-cols-${columns.lg}`}`);
  if (columns.xl) parts.push(`xl:${COLUMNS_CLASSES[columns.xl] || `grid-cols-${columns.xl}`}`);
  return parts.join(' ');
}

export function Grid({ columns, rowGap, colGap, gap, autoFlow, className, testId, children, ...rest }: GridProps) {
  const gapValue = gap ?? (rowGap || colGap ? undefined : 'md');
  const gapClass = gapValue ? (typeof gapValue === 'string' || typeof gapValue === 'number' ? `gap-[${gapValue}]` : GAP_CLASSES[gapValue]) : '';
  const rowGapClass = rowGap ? (typeof rowGap === 'string' || typeof rowGap === 'number' ? `gap-y-[${rowGap}]` : `gap-y-${rowGap}`) : '';
  const colGapClass = colGap ? (typeof colGap === 'string' || typeof colGap === 'number' ? `gap-x-[${colGap}]` : `gap-x-${colGap}`) : '';

  return (
    <div
      className={cn(
        'grid',
        getResponsiveColumns(columns),
        gapClass,
        rowGapClass,
        colGapClass,
        autoFlow && `grid-auto-flow-${autoFlow}`,
        className
      )}
      data-testid={testId}
      {...rest}
    >
      {children}
    </div>
  );
}

Grid.displayName = 'Grid';

// ============================================================
// Container
// ============================================================

export interface ContainerProps extends BaseComponentProps {
  /** 最大宽度 */
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'full' | number | string;
  /** 内边距 */
  padding?: ComponentSize | 'none';
  /** 居中 */
  center?: boolean;
}

const MAX_WIDTH_CLASSES: Record<string, string> = {
  sm: 'max-w-3xl',      // 480px
  md: 'max-w-5xl',      // 640px
  lg: 'max-w-7xl',      // 800px
  xl: 'max-w-[960px]',  // 960px (设置面板)
  '2xl': 'max-w-[1280px]',
  full: 'max-w-full',
};

const PADDING_CLASSES_C: Record<string, string> = {
  none: 'px-0',
  xs: 'px-2',
  sm: 'px-3',
  md: 'px-4',
  lg: 'px-6',
  xl: 'px-8',
};

export function Container({ maxWidth = 'lg', padding = 'md', center = true, className, testId, children, ...rest }: ContainerProps) {
  const maxWidthClass = typeof maxWidth === 'number' ? `max-w-[${maxWidth}px]` : (typeof maxWidth === 'string' && /^\d/.test(maxWidth) ? `max-w-[${maxWidth}]` : MAX_WIDTH_CLASSES[maxWidth] || 'max-w-full');
  const paddingClass = typeof padding === 'string' && padding in PADDING_CLASSES_C ? PADDING_CLASSES_C[padding] : `px-[${padding}]`;

  return (
    <div
      className={cn(
        'w-full mx-auto',
        maxWidthClass,
        paddingClass,
        className
      )}
      data-testid={testId}
      {...rest}
    >
      {children}
    </div>
  );
}

Container.displayName = 'Container';

// ============================================================
// ScrollArea
// ============================================================

export interface ScrollAreaProps extends BaseComponentProps {
  /** 滚动方向 */
  direction?: 'vertical' | 'horizontal' | 'both';
  /** 滚动条样式 */
  scrollbar?: 'auto' | 'thin' | 'none';
  /** 最大高度 */
  maxHeight?: string | number;
  /** 最大宽度 */
  maxWidth?: string | number;
}

const SCROLLBAR_CLASSES: Record<string, string> = {
  auto: '',
  thin: 'scrollbar-thin scrollbar-track-transparent scrollbar-thumb-border',
  none: 'scrollbar-hide',
};

const DIRECTION_CLASSES_S: Record<string, string> = {
  vertical: 'overflow-y-auto overflow-x-hidden',
  horizontal: 'overflow-x-auto overflow-y-hidden',
  both: 'overflow-auto',
};

export function ScrollArea({ direction = 'vertical', scrollbar = 'thin', maxHeight, maxWidth, className, testId, children, ...rest }: ScrollAreaProps) {
  return (
    <div
      className={cn(
        DIRECTION_CLASSES_S[direction],
        SCROLLBAR_CLASSES[scrollbar],
        maxHeight && `max-h-[${maxHeight}]`,
        maxWidth && `max-w-[${maxWidth}]`,
        className
      )}
      data-testid={testId}
      {...rest}
    >
      {children}
    </div>
  );
}

ScrollArea.displayName = 'ScrollArea';

// ============================================================
// Separator
// ============================================================

export interface SeparatorProps extends BaseComponentProps {
  /** 方向 */
  orientation?: 'horizontal' | 'vertical';
  /** 线型 */
  variant?: 'solid' | 'dashed' | 'dotted';
  /** 长度 */
  length?: string | number;
  /** 是否带文本 */
  decorative?: boolean;
}

export function Separator({ orientation = 'horizontal', variant = 'solid', length, decorative = true, testId, className, ...rest }: SeparatorProps) {
  const isVertical = orientation === 'vertical';
  const variantClasses: Record<string, string> = {
    solid: 'border-solid',
    dashed: 'border-dashed',
    dotted: 'border-dotted',
  };

  if (decorative) {
    return (
      <hr
        className={cn(
          'border-border',
          variantClasses[variant],
          'border-[1px]',
          isVertical ? 'h-full w-0' : 'w-full h-0',
          length && (isVertical ? `h-[${length}]` : `w-[${length}]`),
          className
        )}
        aria-orientation={orientation}
        data-testid={testId}
        {...rest}
      />
    );
  }

  return (
    <div
      className={cn(
        'flex items-center gap-2',
        isVertical ? 'flex-col' : 'flex-row',
        className
      )}
      role="separator"
      aria-orientation={orientation}
      data-testid={testId}
      {...rest}
    >
      <div className={cn('flex-1 border-t', isVertical && 'border-l', 'w-full', variantClasses[variant], 'border-[1px]')} />
      <div className={cn('flex-1 border-t', isVertical && 'border-l', 'w-full', variantClasses[variant], 'border-[1px]')} />
    </div>
  );
}

Separator.displayName = 'Separator';

export type { CardProps, FlexProps, GridProps, ContainerProps, ScrollAreaProps, SeparatorProps };