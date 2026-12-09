// Box - 基础布局盒子组件
// 语义化 div，仅提供 Design Token 映射的布局属性，无额外样式

import { forwardRef, type HTMLAttributes } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps, ResponsiveValue, ComponentSize } from '../types';

export interface BoxProps extends BaseComponentProps {
  /** 显示类型 */
  display?: ResponsiveValue<'block' | 'inline-block' | 'flex' | 'inline-flex' | 'grid' | 'none'>;
  /** Flex 方向 */
  flexDirection?: ResponsiveValue<'row' | 'col' | 'row-reverse' | 'col-reverse'>;
  /** Flex 对齐 */
  alignItems?: ResponsiveValue<'flex-start' | 'center' | 'flex-end' | 'stretch' | 'baseline'>;
  /** Flex 主轴对齐 */
  justifyContent?: ResponsiveValue<'flex-start' | 'center' | 'flex-end' | 'space-between' | 'space-around' | 'space-evenly'>;
  /** Flex 换行 */
  flexWrap?: ResponsiveValue<'wrap' | 'nowrap' | 'wrap-reverse'>;
  /** Flex 间距 */
  gap?: ResponsiveValue<ComponentSize | number | string>;
  /** 内边距 */
  p?: ResponsiveValue<ComponentSize | number | string>;
  px?: ResponsiveValue<ComponentSize | number | string>;
  py?: ResponsiveValue<ComponentSize | number | string>;
  pt?: ResponsiveValue<ComponentSize | number | string>;
  pr?: ResponsiveValue<ComponentSize | number | string>;
  pb?: ResponsiveValue<ComponentSize | number | string>;
  pl?: ResponsiveValue<ComponentSize | number | string>;
  /** 外边距 */
  m?: ResponsiveValue<ComponentSize | number | string>;
  mx?: ResponsiveValue<ComponentSize | number | string>;
  my?: ResponsiveValue<ComponentSize | number | string>;
  mt?: ResponsiveValue<ComponentSize | number | string>;
  mr?: ResponsiveValue<ComponentSize | number | string>;
  mb?: ResponsiveValue<ComponentSize | number | string>;
  ml?: ResponsiveValue<ComponentSize | number | string>;
  /** 宽度 */
  width?: ResponsiveValue<string | number>;
  /** 高度 */
  height?: ResponsiveValue<string | number>;
  /** 最小宽度 */
  minWidth?: ResponsiveValue<string | number>;
  /** 最大宽度 */
  maxWidth?: ResponsiveValue<string | number>;
  /** 最小高度 */
  minHeight?: ResponsiveValue<string | number>;
  /** 最大高度 */
  maxHeight?: ResponsiveValue<string | number>;
  /** 溢出处理 */
  overflow?: ResponsiveValue<'visible' | 'hidden' | 'scroll' | 'auto' | 'clip'>;
  overflowX?: ResponsiveValue<'visible' | 'hidden' | 'scroll' | 'auto' | 'clip'>;
  overflowY?: ResponsiveValue<'visible' | 'hidden' | 'scroll' | 'auto' | 'clip'>;
  /** 定位 */
  position?: ResponsiveValue<'static' | 'relative' | 'absolute' | 'fixed' | 'sticky'>;
  top?: ResponsiveValue<string | number>;
  right?: ResponsiveValue<string | number>;
  bottom?: ResponsiveValue<string | number>;
  left?: ResponsiveValue<string | number>;
  /** Z-Index */
  zIndex?: number | 'sticky' | 'dropdown' | 'drawer' | 'modal' | 'toast';
  /** 圆角 */
  borderRadius?: ComponentSize | 'none' | 'full';
  /** 边框 */
  border?: boolean | 'top' | 'bottom' | 'left' | 'right';
  /** 背景 */
  background?: 'primary' | 'secondary' | 'tertiary' | 'inset' | 'transparent' | 'glass';
  /** 不透明度 */
  opacity?: number | string;
  /** 指针事件 */
  pointerEvents?: 'auto' | 'none';
  /** 用户选择 */
  userSelect?: 'auto' | 'none' | 'text' | 'contain' | 'all';
  /** 组件渲染为的 HTML 标签 */
  as?: keyof JSX.IntrinsicElements;
}

/** 将响应式值转换为 Tailwind 类名 */
function responsiveValueToClass(prefix: string, value: ResponsiveValue<string | number> | undefined): string {
  if (value === undefined) return '';
  if (typeof value === 'object') {
    return Object.entries(value)
      .map(([bp, v]) => bp === 'base' ? `${prefix}-${v}` : `${bp}:${prefix}-${v}`)
      .join(' ');
  }
  return `${prefix}-${value}`;
}

/** 将尺寸 Token 转换为像素值类名 */
function sizeToClass(value: ComponentSize | number | string | undefined): string {
  if (value === undefined) return '';
  if (typeof value === 'number') return `${value}px`;
  if (value === 'xs') return '4px';
  if (value === 'sm') return '8px';
  if (value === 'md') return '16px';
  if (value === 'lg') return '24px';
  if (value === 'xl') return '32px';
  return value;
}

export const Box = forwardRef<HTMLDivElement, BoxProps>(
  ({
    display,
    flexDirection,
    alignItems,
    justifyContent,
    flexWrap,
    gap,
    p, px, py, pt, pr, pb, pl,
    m, mx, my, mt, mr, mb, ml,
    width,
    height,
    minWidth,
    maxWidth,
    minHeight,
    maxHeight,
    overflow,
    overflowX,
    overflowY,
    position,
    top,
    right,
    bottom,
    left,
    zIndex,
    borderRadius,
    border,
    background,
    opacity,
    pointerEvents,
    userSelect,
    as: Component = 'div',
    className,
    testId,
    ...rest
  }, ref) => {
    // 构建 Tailwind 类名
    const classes: string[] = [];

    // Display
    if (display) classes.push(responsiveValueToClass('', display as string));

    // Flex
    if (flexDirection) classes.push(responsiveValueToClass('flex', flexDirection as string));
    if (alignItems) classes.push(responsiveValueToClass('items', alignItems as string));
    if (justifyContent) classes.push(responsiveValueToClass('justify', justifyContent as string));
    if (flexWrap) classes.push(responsiveValueToClass('flex', flexWrap as string));

    // Gap
    if (gap !== undefined) {
      const gapVal = sizeToClass(gap as ComponentSize);
      classes.push(responsiveValueToClass('gap', gapVal));
    }

    // Padding
    const paddingProps = { p, px, py, pt, pr, pb, pl };
    Object.entries(paddingProps).forEach(([key, val]) => {
      if (val !== undefined) {
        const valStr = sizeToClass(val as ComponentSize);
        classes.push(responsiveValueToClass(key, valStr));
      }
    });

    // Margin
    const marginProps = { m, mx, my, mt, mr, mb, ml };
    Object.entries(marginProps).forEach(([key, val]) => {
      if (val !== undefined) {
        const valStr = sizeToClass(val as ComponentSize);
        classes.push(responsiveValueToClass(key, valStr));
      }
    });

    // Width/Height
    if (width !== undefined) classes.push(responsiveValueToClass('w', String(width)));
    if (height !== undefined) classes.push(responsiveValueToClass('h', String(height)));
    if (minWidth !== undefined) classes.push(responsiveValueToClass('min-w', String(minWidth)));
    if (maxWidth !== undefined) classes.push(responsiveValueToClass('max-w', String(maxWidth)));
    if (minHeight !== undefined) classes.push(responsiveValueToClass('min-h', String(minHeight)));
    if (maxHeight !== undefined) classes.push(responsiveValueToClass('max-h', String(maxHeight)));

    // Overflow
    if (overflow) classes.push(responsiveValueToClass('overflow', overflow as string));
    if (overflowX) classes.push(responsiveValueToClass('overflow-x', overflowX as string));
    if (overflowY) classes.push(responsiveValueToClass('overflow-y', overflowY as string));

    // Position
    if (position) classes.push(responsiveValueToClass('', position as string));
    if (top !== undefined) classes.push(responsiveValueToClass('top', String(top)));
    if (right !== undefined) classes.push(responsiveValueToClass('right', String(right)));
    if (bottom !== undefined) classes.push(responsiveValueToClass('bottom', String(bottom)));
    if (left !== undefined) classes.push(responsiveValueToClass('left', String(left)));

    // Z-Index
    if (zIndex !== undefined) {
      const zMap: Record<string, number> = { sticky: 100, dropdown: 200, drawer: 300, modal: 400, toast: 500 };
      const zVal = typeof zIndex === 'string' ? zMap[zIndex] : zIndex;
      classes.push(`z-[${zVal}]`);
    }

    // Border Radius
    if (borderRadius) {
      const radiusMap: Record<string, string> = {
        none: 'rounded-none',
        xs: 'rounded-[2px]',
        sm: 'rounded-sm',
        md: 'rounded-md',
        lg: 'rounded-lg',
        xl: 'rounded-xl',
        full: 'rounded-full',
      };
      classes.push(radiusMap[borderRadius] || `rounded-[${borderRadius}]`);
    }

    // Border
    if (border) {
      if (border === true) classes.push('border border-border');
      else classes.push(`border-${border} border-border`);
    }

    // Background
    if (background) {
      const bgMap: Record<string, string> = {
        primary: 'bg-bg-primary',
        secondary: 'bg-bg-secondary',
        tertiary: 'bg-bg-tertiary',
        inset: 'bg-bg-inset',
        transparent: 'bg-transparent',
        glass: 'app-glass',
      };
      classes.push(bgMap[background] || background);
    }

    // Opacity
    if (opacity !== undefined) classes.push(`opacity-[${opacity}]`);

    // Pointer Events
    if (pointerEvents) classes.push(`pointer-events-${pointerEvents}`);

    // User Select
    if (userSelect) classes.push(`select-${userSelect}`);

    return (
      <Component
        ref={ref}
        className={cn(classes.join(' '), className)}
        data-testid={testId}
        {...rest}
      />
    );
  }
);

Box.displayName = 'Box';

// 导出类型供外部使用
export type { BoxProps };