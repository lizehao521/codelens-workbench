// Toast / Alert / Skeleton / Spinner / Progress / EmptyState - 反馈组件
// 设计原则：零裸色值、Design Tokens 优先、完整无障碍、动效符合 reduced-motion

import { forwardRef, useState, useEffect, type HTMLAttributes } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps, ComponentTone, ComponentSize } from '../types';
import { CircleCheck, CircleX, Info, Loader, X } from 'lucide-react';
import { useUiStore, type ToastVariant } from '../../../stores/uiStore';

// ============================================================
// Toast
// ============================================================

const TOAST_VARIANT_CONFIG: Record<ToastVariant, { icon: typeof CircleCheck; className: string }> = {
  info: { icon: Info, className: 'text-text-secondary' },
  success: { icon: CircleCheck, className: 'text-success' },
  error: { icon: CircleX, className: 'text-danger' },
  loading: { icon: Loader, className: 'text-accent animate-spin' },
};

export interface ToastProps extends BaseComponentProps {
  id: string;
  message: string;
  variant: ToastVariant;
  duration?: number; // ms，默认 2000，0 = 不自动关闭
  action?: { label: string; onClick: () => void };
  onClose: (id: string) => void;
}

export function Toast({ id, message, variant, duration = 2000, action, onClose, testId, className }: ToastProps) {
  const { icon: Icon, className: iconClass } = TOAST_VARIANT_CONFIG[variant] ?? TOAST_VARIANT_CONFIG.info;
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (duration > 0) {
      const timer = setTimeout(() => {
        setVisible(false);
        setTimeout(() => onClose(id), 150);
      }, duration);
      return () => clearTimeout(timer);
    }
  }, [duration, id, onClose]);

  if (!visible) return null;

  return (
    <div
      className={cn(
        'toast-in pointer-events-auto flex items-start gap-2 rounded-md',
        'border border-border bg-bg-tertiary px-3 py-2 text-sm text-text-primary shadow-overlay',
        'max-w-[360px] w-full',
        className
      )}
      role="status"
      aria-live={variant === 'error' ? 'assertive' : 'polite'}
      data-testid={testId}
    >
      <Icon size={16} className={cn('shrink-0 mt-0.5', iconClass)} aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="break-words">{message}</p>
        {action && (
          <button
            type="button"
            onClick={() => { action.onClick(); onClose(id); }}
            className="mt-1.5 text-xs font-medium text-accent hover:underline"
          >
            {action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => { setVisible(false); setTimeout(() => onClose(id), 150); }}
        className="shrink-0 text-text-tertiary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded p-0.5"
        aria-label="关闭通知"
      >
        <X size={14} />
      </button>
    </div>
  );
}

Toast.displayName = 'Toast';

// Toast 容器
export function ToastContainer() {
  const toasts = useUiStore((s) => s.toasts);
  const dismiss = useUiStore((s) => s.dismissToast);

  return (
    <div
      className="pointer-events-none fixed left-1/2 bottom-6 z-[var(--c-z-toast)] flex -translate-x-1/2 flex-col items-center gap-2 md:top-16 md:bottom-auto"
      role="region"
      aria-label="通知"
      data-testid="toast-container"
    >
      {toasts.map((toast) => (
        <Toast key={toast.id} {...toast} onClose={dismiss} />
      ))}
    </div>
  );
}

ToastContainer.displayName = 'ToastContainer';

// ============================================================
// Alert
// ============================================================

export type AlertVariant = 'info' | 'success' | 'warning' | 'danger';

const ALERT_VARIANT_CONFIG: Record<AlertVariant, { icon: typeof CircleCheck; bg: string; border: string; text: string; iconColor: string }> = {
  info: { icon: Info, bg: 'bg-bg-tertiary', border: 'border-border', text: 'text-text-primary', iconColor: 'text-text-secondary' },
  success: { icon: CircleCheck, bg: 'bg-success-subtle', border: 'border-success', text: 'text-success', iconColor: 'text-success' },
  warning: { icon: Loader, bg: 'bg-warning-subtle', border: 'border-warning', text: 'text-warning', iconColor: 'text-warning' },
  danger: { icon: CircleX, bg: 'bg-danger-subtle', border: 'border-danger', text: 'text-danger', iconColor: 'text-danger' },
};

export interface AlertProps extends BaseComponentProps {
  /** 标题 */
  title?: string;
  /** 内容 */
  children: React.ReactNode;
  /** 变体 */
  variant?: AlertVariant;
  /** 可关闭 */
  dismissible?: boolean;
  /** 关闭回调 */
  onDismiss?: () => void;
  /** 图标 */
  icon?: React.ReactNode;
}

export function Alert({ title, children, variant = 'info', dismissible = false, onDismiss, icon, testId, className }: AlertProps) {
  const config = ALERT_VARIANT_CONFIG[variant];
  const Icon = icon || config.icon;
  const [visible, setVisible] = useState(true);

  if (!visible) return null;

  return (
    <div
      className={cn(
        'rounded-md border p-3',
        config.bg,
        config.border,
        config.text,
        className
      )}
      role="alert"
      aria-live="polite"
      data-testid={testId}
    >
      <div className="flex items-start gap-2">
        <div className={cn('shrink-0 mt-0.5', config.iconColor)}>
          <Icon size={16} aria-hidden="true" />
        </div>
        <div className="flex-1 min-w-0">
          {title && <p className="font-medium text-sm">{title}</p>}
          <div className={cn('mt-1', title ? 'text-sm' : '')}>{children}</div>
        </div>
        {dismissible && (
          <button
            type="button"
            onClick={() => { setVisible(false); onDismiss?.(); }}
            className="shrink-0 p-0.5 hover:opacity-70 transition-opacity"
            aria-label="关闭提示"
          >
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

Alert.displayName = 'Alert';

// ============================================================
// Skeleton
// ============================================================

export interface SkeletonProps extends BaseComponentProps {
  /** 变体 */
  variant?: 'text' | 'circular' | 'rectangular';
  /** 宽度 */
  width?: string | number;
  /** 高度 */
  height?: string | number;
  /** 行数（text 变体） */
  lines?: number;
  /** 是否显示动画 */
  animated?: boolean;
}

export function Skeleton({ variant = 'text', width, height, lines = 3, animated = true, testId, className }: SkeletonProps) {
  if (variant === 'text') {
    return (
      <div className={cn('space-y-2', className)} data-testid={testId}>
        {Array.from({ length: lines }).map((_, i) => (
          <div
            key={i}
            className={cn(
              'rounded',
              animated ? 'skeleton' : 'bg-bg-tertiary',
              i === lines - 1 && 'w-3/4',
              'h-4'
            )}
            style={{ width: i === lines - 1 ? '75%' : '100%' }}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      className={cn(
        'rounded',
        animated ? 'skeleton' : 'bg-bg-tertiary',
        variant === 'circular' && 'rounded-full',
        className
      )}
      style={{
        width: width ?? '100%',
        height: height ?? (variant === 'circular' ? '1rem' : '1rem'),
        borderRadius: variant === 'circular' ? '9999px' : 'var(--radius-md)',
      }}
      data-testid={testId}
    />
  );
}

Skeleton.displayName = 'Skeleton';

// 预设骨架组合
export function CardSkeleton() {
  return (
    <div className="space-y-3 p-4" data-testid="card-skeleton">
      <div className="flex items-center gap-3">
        <Skeleton variant="circular" width={40} height={40} />
        <div className="flex-1 space-y-2">
          <Skeleton variant="text" lines={1} width="40%" />
          <Skeleton variant="text" lines={1} width="60%" />
        </div>
      </div>
      <Skeleton variant="rectangular" height={120} />
      <div className="flex gap-2">
        <Skeleton variant="text" lines={1} width="100%" />
        <Skeleton variant="text" lines={1} width="100%" />
      </div>
    </div>
  );
}

export function ToolCallCardSkeleton() {
  return (
    <div className="rounded-md border border-border-subtle bg-bg-tertiary" data-testid="tool-call-card-skeleton">
      <div className="flex items-center gap-2 px-2.5 py-2">
        <Skeleton variant="circular" width={14} height={14} />
        <Skeleton variant="text" lines={1} width="40%" />
        <Skeleton variant="circular" width={40} height={20} />
        <Skeleton variant="text" lines={1} width="50px" />
      </div>
      <div className="border-t border-border-subtle px-2.5 py-1.5">
        <Skeleton variant="text" lines={1} width="80%" />
      </div>
    </div>
  );
}

// ============================================================
// Spinner
// ============================================================

export type SpinnerSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SPINNER_SIZE_MAP: Record<SpinnerSize, number> = {
  xs: 12,
  sm: 16,
  md: 20,
  lg: 24,
  xl: 32,
};

export interface SpinnerProps extends BaseComponentProps {
  /** 尺寸 */
  size?: SpinnerSize;
  /** 颜色语义 */
  tone?: ComponentTone;
  /** 文本 */
  label?: string;
  /** 是否为页面级加载 */
  page?: boolean;
}

export function Spinner({ size = 'md', tone = 'accent', label, page = false, testId, className }: SpinnerProps) {
  const sizePx = SPINNER_SIZE_MAP[size];
  const toneClasses: Record<ComponentTone, string> = {
    default: 'text-text-secondary',
    success: 'text-success',
    warning: 'text-warning',
    danger: 'text-danger',
    accent: 'text-accent',
    muted: 'text-text-tertiary',
  };

  if (page) {
    return (
      <div
        className={cn('fixed inset-0 z-[var(--c-z-modal)] flex items-center justify-center bg-bg-primary/80 backdrop-blur-sm', className)}
        role="status"
        aria-live="polite"
        aria-label={label || '加载中'}
        data-testid={testId}
      >
        <div className="flex flex-col items-center gap-3">
          <svg
            className={cn('animate-spin', toneClasses[tone])}
            width={sizePx * 2}
            height={sizePx * 2}
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
          </svg>
          {label && <p className="text-sm text-text-secondary">{label}</p>}
        </div>
      </div>
    );
  }

  return (
    <svg
      className={cn('animate-spin', toneClasses[tone], className)}
      width={sizePx}
      height={sizePx}
      viewBox="0 0 24 24"
      fill="none"
      role="status"
      aria-label={label || '加载中'}
      aria-hidden={!label}
      data-testid={testId}
    >
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
    </svg>
  );
}

Spinner.displayName = 'Spinner';

// ============================================================
// Progress
// ============================================================

export interface ProgressProps extends BaseComponentProps {
  /** 进度值 0-100 */
  value: number;
  /** 最大值 */
  max?: number;
  /** 尺寸 */
  size?: 'sm' | 'md' | 'lg';
  /** 颜色语义 */
  tone?: ComponentTone;
  /** 显示标签 */
  showLabel?: boolean;
  /** 标签格式化 */
  formatLabel?: (value: number, max: number) => string;
  /** 条纹 */
  striped?: boolean;
  /** 动画 */
  animated?: boolean;
}

const PROGRESS_HEIGHT_MAP: Record<string, string> = {
  sm: 'h-1.5',
  md: 'h-2',
  lg: 'h-3',
};

const TONE_PROGRESS_MAP: Record<ComponentTone, string> = {
  default: 'bg-border',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  accent: 'bg-accent',
  muted: 'bg-border-subtle',
};

export function Progress({ value, max = 100, size = 'md', tone = 'accent', showLabel = false, formatLabel, striped = false, animated = false, testId, className }: ProgressProps) {
  const percentage = Math.min(100, Math.max(0, (value / max) * 100));
  const label = formatLabel ? formatLabel(value, max) : `${Math.round(percentage)}%`;

  return (
    <div className={cn('w-full', className)} data-testid={testId} role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={label}>
      {showLabel && (
        <div className="flex justify-between text-xs text-text-tertiary mb-1">
          <span>{label}</span>
        </div>
      )}
      <div className={cn('relative overflow-hidden rounded-full bg-bg-tertiary', PROGRESS_HEIGHT_MAP[size])}>
        <div
          className={cn(
            'h-full rounded-full transition-all duration-300 ease-standard',
            TONE_PROGRESS_MAP[tone],
            striped && 'bg-[linear-gradient(45deg,rgba(255,255,255,.15)_25%,transparent_25%,transparent_50%,rgba(255,255,255,.15)_50%,rgba(255,255,255,.15)_75%,transparent_75%,transparent)] bg-[size:1rem_1rem]',
            animated && striped && 'animate-[progress-stripe_1s_linear_infinite]'
          )}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}

Progress.displayName = 'Progress';

// ============================================================
// EmptyState
// ============================================================

export interface EmptyStateProps extends BaseComponentProps {
  /** 标题 */
  title: string;
  /** 描述 */
  description?: string;
  /** 图标 */
  icon?: React.ReactNode;
  /** 主要操作 */
  action?: { label: string; onClick: () => void; variant?: 'primary' | 'secondary' };
  /** 次要操作 */
  secondaryAction?: { label: string; onClick: () => void };
}

export function EmptyState({ title, description, icon, action, secondaryAction, testId, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center text-center py-12 px-4', className)} data-testid={testId}>
      {icon && (
        <div className="mb-4 text-text-tertiary" style={{ width: 64, height: 64 }}>
          {icon}
        </div>
      )}
      <h3 className="text-lg font-semibold text-text-primary mb-1.5">{title}</h3>
      {description && (
        <p className="text-sm text-text-secondary mb-4 max-w-[320px]">{description}</p>
      )}
      {(action || secondaryAction) && (
        <div className="flex flex-col sm:flex-row items-center gap-2 w-full max-w-[320px]">
          {action && (
            <button
              type="button"
              onClick={action.onClick}
              className={cn(
                'w-full sm:w-auto rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-150',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2',
                action.variant === 'primary'
                  ? 'bg-accent text-text-on-accent hover:bg-accent-hover'
                  : 'border border-border text-text-primary hover:bg-bg-tertiary'
              )}
            >
              {action.label}
            </button>
          )}
          {secondaryAction && (
            <button
              type="button"
              onClick={secondaryAction.onClick}
              className={cn(
                'w-full sm:w-auto rounded-md border border-border px-3 py-1.5 text-sm text-text-primary',
                'transition-colors duration-150 hover:bg-bg-tertiary',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2'
              )}
            >
              {secondaryAction.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

EmptyState.displayName = 'EmptyState';

// 新会话空状态预设
export function NewSessionEmptyState(onExampleClick?: (text: string) => void) {
  const examples = [
    { icon: 'Globe', text: '抓 https://example.com/api/docs 里的接口列表,按方法分类成表格' },
    { icon: 'FileText', text: '读 workspace/data.csv,算每列均值与标准差,把偏离超过 2σ 的行单独列出' },
    { icon: 'Calculator', text: '用计算工具算 (1234.5*87)/13,给出保留两位小数的结果' },
  ];

  return (
    <EmptyState
      title="4 类工具待命中"
      description="HTTP 请求 · 文件读写 · 计算与系统 · MCP 生态接入"
      action={{ label: '新建会话', onClick: () => {} }}
      className="max-w-md"
    >
      <div className="mt-4 w-full max-w-[400px] space-y-2">
        {examples.map((ex, i) => (
          <button
            key={i}
            onClick={() => onExampleClick?.(ex.text)}
            className={cn(
              'w-full text-left p-3 rounded-md border border-border bg-bg-secondary',
              'transition-colors duration-150 hover:border-accent hover:bg-bg-tertiary',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
            )}
          >
            <div className="flex items-start gap-2">
              <span className="shrink-0 text-text-secondary" style={{ width: 20 }}>[{ex.icon}]</span>
              <span className="text-sm text-text-primary break-words">{ex.text}</span>
            </div>
          </button>
        ))}
      </div>
      <p className="mt-4 text-[11px] text-text-tertiary">快捷键: Enter 发送 · Shift+Enter 换行</p>
    </EmptyState>
  );
}

export type { ToastProps, AlertProps, SkeletonProps, SpinnerProps, ProgressProps, EmptyStateProps };