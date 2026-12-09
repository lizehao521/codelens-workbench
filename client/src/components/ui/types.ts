// UI 组件库 v1.0 - 共享类型定义
// 所有组件共用的基础类型，确保 API 一致性

import type { HTMLAttributes, ReactNode, ForwardRefExoticComponent, RefAttributes } from 'react';

// ============================================================
// 基础组件通用属性
// ============================================================

/** 所有组件的基础属性：className + testId */
export interface BaseComponentProps extends HTMLAttributes<HTMLElement> {
  /** 追加类名（合并策略：cn()） */
  className?: string;
  /** 测试用 data-testid，统一约定 */
  testId?: string;
}

// ============================================================
// 尺寸系统（4px 基准网格对齐）
// ============================================================

/** 组件尺寸标度：xs=24px, sm=32px, md=40px, lg=48px, xl=56px 最小触摸目标 44px */
export type ComponentSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

/** 尺寸到高度的映射（内部使用） */
export const SIZE_HEIGHT_MAP: Record<ComponentSize, string> = {
  xs: '20px',  // 紧凑场景
  sm: '28px',  // 辅助操作
  md: '36px',  // 标准（默认）
  lg: '44px',  // 主要操作，触屏友好
  xl: '52px',  // 英雄按钮
};

/** 尺寸到内边距的映射 */
export const SIZE_PADDING_MAP: Record<ComponentSize, string> = {
  xs: '0 8px',
  sm: '0 10px',
  md: '0 12px',
  lg: '0 16px',
  xl: '0 20px',
};

// ============================================================
// 变体系统
// ============================================================

/** 组件视觉变体：语义化命名，禁止任意字符串 */
export type ComponentVariant = 
  | 'primary'      // 主要：bg-accent，主 CTA
  | 'secondary'    // 次要：border-border，轮廓风格
  | 'ghost'        // 幽灵：透明背景，hover bg-bg-tertiary
  | 'danger'       // 危险：border-danger text-danger
  | 'soft'         // 柔和：bg-accent-subtle text-accent
  | 'outline';     // 轮廓：border-border bg-transparent

/** 变体到语义色的映射（内部使用） */
export const VARIANT_SEMANTIC_MAP: Record<ComponentVariant, { bg: string; border: string; text: string; hoverBg: string }> = {
  primary:   { bg: 'var(--c-accent)', border: 'var(--c-accent)', text: 'var(--c-text-on-accent)', hoverBg: 'var(--c-accent-hover)' },
  secondary: { bg: 'transparent', border: 'var(--c-border)', text: 'var(--c-text-primary)', hoverBg: 'var(--c-bg-tertiary)' },
  ghost:     { bg: 'transparent', border: 'transparent', text: 'var(--c-text-primary)', hoverBg: 'var(--c-bg-tertiary)' },
  danger:    { bg: 'transparent', border: 'var(--c-danger)', text: 'var(--c-danger)', hoverBg: 'var(--c-danger-subtle)' },
  soft:      { bg: 'var(--c-accent-subtle)', border: 'transparent', text: 'var(--c-accent)', hoverBg: 'var(--c-accent-hover)' },
  outline:   { bg: 'transparent', border: 'var(--c-border)', text: 'var(--c-text-primary)', hoverBg: 'var(--c-bg-tertiary)' },
};

// ============================================================
// 色调系统（语义化，用于 Badge、Alert 等）
// ============================================================

/** 组件色调：语义化命名，映射到 Design Tokens */
export type ComponentTone = 'default' | 'success' | 'warning' | 'danger' | 'accent' | 'muted';

/** 色调到 Token 的映射 */
export const TONE_TOKEN_MAP: Record<ComponentTone, { bg: string; bgSubtle: string; text: string; border: string }> = {
  default: { bg: 'var(--c-bg-tertiary)', bgSubtle: 'var(--c-bg-tertiary)', text: 'var(--c-text-primary)', border: 'var(--c-border)' },
  success: { bg: 'var(--c-success)', bgSubtle: 'var(--c-success-subtle)', text: 'var(--c-success)', border: 'var(--c-success)' },
  warning: { bg: 'var(--c-warning)', bgSubtle: 'var(--c-warning-subtle)', text: 'var(--c-warning)', border: 'var(--c-warning)' },
  danger:  { bg: 'var(--c-danger)', bgSubtle: 'var(--c-danger-subtle)', text: 'var(--c-danger)', border: 'var(--c-danger)' },
  accent:  { bg: 'var(--c-accent)', bgSubtle: 'var(--c-accent-subtle)', text: 'var(--c-accent)', border: 'var(--c-accent)' },
  muted:   { bg: 'var(--c-bg-inset)', bgSubtle: 'var(--c-bg-inset)', text: 'var(--c-text-tertiary)', border: 'var(--c-border-subtle)' },
};

// ============================================================
// 通用图标位置
// ============================================================

/** 图标相对内容的位置 */
export type IconPosition = 'start' | 'end';

// ============================================================
// 加载状态
// ============================================================

/** 组件加载态属性 */
export interface LoadingProps {
  /** 是否显示加载态 */
  loading?: boolean;
  /** 加载时显示的文本（可选） */
  loadingText?: string;
}

// ============================================================
// 禁用状态
// ============================================================

/** 组件禁用态属性 */
export interface DisabledProps {
  /** 是否禁用 */
  disabled?: boolean;
}

// ============================================================
// 完整组件基础属性组合（最常用的组合）
// ============================================================

/** 标准交互组件基础属性 */
export type InteractiveComponentProps = BaseComponentProps & LoadingProps & DisabledProps;

/** 纯展示组件基础属性 */
export type DisplayComponentProps = BaseComponentProps;

// ============================================================
// ForwardRef 类型工具
// ============================================================

/** 带 ref 的组件类型 */
export type ForwardRefComponent<T, P = {}> = ForwardRefExoticComponent<P & RefAttributes<T>>;

/** 创建带 ref 组件的类型辅助 */
export type ComponentWithRef<T, P> = ForwardRefExoticComponent<P & RefAttributes<T>>;

// ============================================================
// 复合组件模式类型
// ============================================================

/** 复合组件子项类型 */
export interface CompoundComponentItem {
  /** 子项唯一标识 */
  key: string;
  /** 子项标签 */
  label: ReactNode;
  /** 子项禁用态 */
  disabled?: boolean;
  /** 子项图标 */
  icon?: ReactNode;
  /** 子项提示 */
  hint?: string;
}

/** Select、Tabs、DropdownMenu 等复合组件通用项类型 */
export type SelectOption = CompoundComponentItem;
export type TabItem = CompoundComponentItem;
export type DropdownMenuItem = CompoundComponentItem & {
  /** 危险操作标记 */
  danger?: boolean;
  /** 分组分隔符 */
  divider?: boolean;
};

// ============================================================
// 表单相关类型
// ============================================================

/** 表单字段错误信息 */
export interface FieldError {
  message: string;
  code?: string;
}

/** 表单字段值类型 */
export type FieldValue = string | number | boolean | string[] | File | null | undefined;

/** 表单值对象 */
export type FormValues = Record<string, FieldValue>;

/** 表单提交处理 */
export type FormSubmitHandler<T extends FormValues = FormValues> = (values: T) => void | Promise<void>;

/** 表单验证函数 */
export type FieldValidator<T = FieldValue> = (value: T, allValues?: FormValues) => string | undefined | Promise<string | undefined>;

// ============================================================
// 响应式断点类型（对齐 Tailwind v4）
// ============================================================

/** 响应式断点键 */
export type BreakpointKey = 'sm' | 'md' | 'lg' | 'xl';

/** 响应式值：单值或按断点分布的对象 */
export type ResponsiveValue<T> = T | Partial<Record<BreakpointKey, T>>;

/** 断点像素值（对齐 design-tokens.css） */
export const BREAKPOINT_VALUES: Record<BreakpointKey, number> = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
};

// ============================================================
// Z-Index 层级（对齐 design-tokens.css）
// ============================================================

/** Z-Index 语义层级 */
export type ZIndexLayer = 'sticky' | 'dropdown' | 'drawer' | 'modal' | 'toast';

/** Z-Index 值映射 */
export const Z_INDEX_VALUES: Record<ZIndexLayer, number> = {
  sticky: 100,
  dropdown: 200,
  drawer: 300,
  modal: 400,
  toast: 500,
};

// ============================================================
// 过渡动效（对齐 design-tokens.css）
// ============================================================

/** 标准过渡时长 */
export const TRANSITION_DURATION = {
  fast: '150ms',
  base: '250ms',
  slow: '350ms',
} as const;

/** 标准缓动函数 */
export const EASING = {
  standard: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
  decelerate: 'cubic-bezier(0, 0, 0.2, 1)',
  accelerate: 'cubic-bezier(0.4, 0, 1, 1)',
} as const;

// ============================================================
// 圆角（对齐 design-tokens.css）
// ============================================================

/** 圆角大小 */
export type RadiusSize = 'none' | 'sm' | 'md' | 'lg' | 'full';

/** 圆角值映射 */
export const RADIUS_VALUES: Record<RadiusSize, string> = {
  none: '0',
  sm: 'var(--radius-sm)',   // 4px
  md: 'var(--radius-md)',   // 8px
  lg: 'var(--radius-lg)',   // 12px
  full: '9999px',
};

// ============================================================
// 阴影（对齐 design-tokens.css）
// ============================================================

/** 阴影层级 */
export type ShadowLevel = 'none' | 'overlay' | 'drag';

/** 阴影值映射 */
export const SHADOW_VALUES: Record<ShadowLevel, string> = {
  none: 'none',
  overlay: 'var(--c-shadow-overlay)',
  drag: 'var(--c-shadow-drag)',
};

// ============================================================
// 焦点环（对齐 design-tokens.css）
// ============================================================

/** 焦点环样式（CSS 变量引用） */
export const FOCUS_RING_STYLE = 'var(--c-focus-ring), 0 0 0 2px var(--c-accent)' as const;

// ============================================================
// 通用事件处理器类型
// ============================================================

/** 点击事件处理器 */
export type ClickHandler = (event: React.MouseEvent<HTMLElement>) => void;

/** 键盘事件处理器 */
export type KeyHandler = (event: React.KeyboardEvent<HTMLElement>) => void;

/** 变更事件处理器（输入框、选择器等） */
export type ChangeHandler<T = string> = (value: T, event?: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => void;

/** 焦点事件处理器 */
export type FocusHandler = (event: React.FocusEvent<HTMLElement>) => void;

// ============================================================
// 插槽/渲染属性模式
// ============================================================

/** 渲染属性模式：children as function */
export type RenderProp<T> = (props: T) => ReactNode;

/** 插槽属性：ReactNode | RenderProp */
export type Slot<T = {}> = ReactNode | RenderProp<T>;

// ============================================================
// 类名合并工具类型（配合 cn()）
// ============================================================

/** 类名值类型（cn 接受的参数） */
export type ClassValue = string | false | null | undefined | Record<string, boolean> | ClassValue[];

/** 类名合并函数类型 */
export interface CnFunction {
  (...values: ClassValue[]): string;
}

// ============================================================
// 导出所有类型供外部使用
// ============================================================

// 重新导出 React 基础类型以便消费者直接从 ui 导入
export type { 
  HTMLAttributes, 
  ReactNode, 
  ForwardRefExoticComponent, 
  RefAttributes,
  MouseEvent,
  KeyboardEvent,
  ChangeEvent,
  FocusEvent,
  CSSProperties,
} from 'react';