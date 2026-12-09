// Text - 语义化文本组件
// 封装 Design Tokens 的字体、字号、颜色、行高，禁止裸色值

import { forwardRef, type HTMLAttributes } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps, ComponentSize, ComponentTone } from '../types';

/** Text 支持的 HTML 标签 */
export type TextAs = 'p' | 'span' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'label' | 'div' | 'dt' | 'dd' | 'figcaption' | 'cite' | 'code' | 'pre' | 'blockquote' | 'address';

/** 字号映射到 Design Tokens */
const SIZE_CLASS_MAP: Record<ComponentSize | 'base' | 'lg' | 'xl' | '2xl' | 'code', string> = {
  xs: 'text-xs',      // 12px
  sm: 'text-sm',      // 13px
  base: 'text-base',  // 14px (UI 基准)
  md: 'text-md',      // 16px (正文)
  lg: 'text-lg',      // 20px
  xl: 'text-xl',      // 24px
  '2xl': 'text-2xl',  // 32px
  code: 'text-code',  // 14px 等宽
};

/** 字重映射 */
const WEIGHT_CLASS_MAP: Record<string, string> = {
  normal: 'font-normal',
  medium: 'font-medium',
  semibold: 'font-semibold',
  bold: 'font-bold',
};

/** 颜色映射到 Design Tokens */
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

/** 文本对齐 */
const ALIGN_CLASS_MAP: Record<string, string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
  justify: 'text-justify',
  start: 'text-start',
  end: 'text-end',
};

/** 文本装饰 */
const DECORATION_CLASS_MAP: Record<string, string> = {
  none: 'no-underline',
  underline: 'underline',
  'line-through': 'line-through',
};

export interface TextProps extends BaseComponentProps {
  /** 渲染标签 */
  as?: TextAs;
  /** 字号 */
  size?: ComponentSize | 'base' | 'lg' | 'xl' | '2xl' | 'code';
  /** 字重 */
  weight?: 'normal' | 'medium' | 'semibold' | 'bold';
  /** 颜色语义 */
  tone?: ComponentTone | 'primary' | 'secondary' | 'tertiary' | 'on-accent' | 'inherit';
  /** 对齐 */
  align?: 'left' | 'center' | 'right' | 'justify' | 'start' | 'end';
  /** 装饰 */
  decoration?: 'none' | 'underline' | 'line-through';
  /** 是否截断 */
  truncate?: boolean | number; // number = max lines
  /** 是否等宽字体 */
  mono?: boolean;
  /** 是否斜体 */
  italic?: boolean;
  /** 行高 */
  leading?: 'none' | 'tight' | 'snug' | 'normal' | 'relaxed' | 'loose';
  /** 字母间距 */
  tracking?: 'tighter' | 'tight' | 'normal' | 'wide' | 'wider' | 'widest' | 'caps';
  /** 空白处理 */
  whitespace?: 'normal' | 'nowrap' | 'pre' | 'pre-line' | 'pre-wrap' | 'break-spaces';
  /** 单词断行 */
  breakWords?: boolean;
}

export const Text = forwardRef<HTMLElement, TextProps>(
  ({
    as: Component = 'p',
    size = 'base',
    weight = 'normal',
    tone = 'primary',
    align,
    decoration,
    truncate,
    mono = false,
    italic = false,
    leading = 'normal',
    tracking,
    whitespace,
    breakWords,
    className,
    testId,
    children,
    ...rest
  }, ref) => {
    const classes: string[] = [];

    // Font family
    classes.push(mono ? 'font-mono' : 'font-sans');

    // Font size
    classes.push(SIZE_CLASS_MAP[size] || 'text-base');

    // Font weight
    classes.push(WEIGHT_CLASS_MAP[weight] || 'font-normal');

    // Color
    classes.push(COLOR_CLASS_MAP[tone] || 'text-text-primary');

    // Alignment
    if (align) classes.push(ALIGN_CLASS_MAP[align]);

    // Decoration
    if (decoration) classes.push(DECORATION_CLASS_MAP[decoration]);

    // Truncate
    if (truncate) {
      if (typeof truncate === 'number') {
        classes.push('line-clamp-' + truncate);
      } else {
        classes.push('truncate');
      }
    }

    // Italic
    if (italic) classes.push('italic');

    // Leading
    if (leading !== 'normal') classes.push(`leading-${leading}`);

    // Tracking
    if (tracking) {
      const trackingMap: Record<string, string> = {
        tighter: 'tracking-tighter',
        tight: 'tracking-tight',
        normal: 'tracking-normal',
        wide: 'tracking-wide',
        wider: 'tracking-wider',
        widest: 'tracking-widest',
        caps: 'tracking-[0.08em]',
      };
      classes.push(trackingMap[tracking] || `tracking-${tracking}`);
    }

    // Whitespace
    if (whitespace) classes.push(`whitespace-${whitespace}`);

    // Break words
    if (breakWords) classes.push('break-words');

    return (
      <Component
        ref={ref}
        className={cn(classes.join(' '), className)}
        data-testid={testId}
        {...rest}
      >
        {children}
      </Component>
    );
  }
);

Text.displayName = 'Text';

export type { TextProps, TextAs };