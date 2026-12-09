// Input - 表单输入框组件
// 设计原则：零裸色值、Design Tokens 优先、完整无障碍、密码显示切换

import { forwardRef, useState, type InputHTMLAttributes, type ChangeEvent } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps, InteractiveComponentProps, IconPosition } from '../types';
import { Icon20 } from '../../primitives/Icon';
import { Eye, EyeOff } from 'lucide-react';

export interface InputProps extends BaseComponentProps, Omit<InputHTMLAttributes<HTMLInputElement>, 'size'>, InteractiveComponentProps {
  /** 关联标签 */
  label?: string;
  /** 错误信息 */
  error?: string;
  /** 提示信息 */
  hint?: string;
  /** 前置图标 */
  leadingIcon?: React.ReactNode;
  /** 后置图标 */
  trailingIcon?: React.ReactNode;
  /** 显示密码切换 */
  showReveal?: boolean;
  /** 尺寸 */
  size?: 'sm' | 'md' | 'lg';
  /** 输入模式 */
  inputMode?: 'text' | 'email' | 'url' | 'tel' | 'numeric' | 'decimal' | 'search';
  /** 自动完成 */
  autoComplete?: string;
  /** 最大长度 */
  maxLength?: number;
  /** 计数器显示 */
  showCount?: boolean;
  /** 只读 */
  readOnly?: boolean;
  /** 占位符 */
  placeholder?: string;
  /** 值 */
  value?: string;
  /** 默认值 */
  defaultValue?: string;
  /** 变更处理 */
  onChange?: (value: string, event: ChangeEvent<HTMLInputElement>) => void;
  /** 失焦处理 */
  onBlur?: (event: React.FocusEvent<HTMLInputElement>) => void;
  /** 聚焦处理 */
  onFocus?: (event: React.FocusEvent<HTMLInputElement>) => void;
  /** 按键处理 */
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
}

const SIZE_CLASSES: Record<string, string> = {
  sm: 'h-8 px-2.5 text-xs',
  md: 'h-10 px-3 text-sm',
  lg: 'h-12 px-4 text-base',
};

const LEADING_ICON_OFFSET: Record<string, string> = {
  sm: 'pl-8',
  md: 'pl-10',
  lg: 'pl-12',
};

const TRAILING_ICON_OFFSET: Record<string, string> = {
  sm: 'pr-8',
  md: 'pr-10',
  lg: 'pr-12',
};

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({
    label,
    error,
    hint,
    leadingIcon,
    trailingIcon,
    showReveal = false,
    size = 'md',
    className,
    disabled,
    readOnly,
    testId,
    id,
    value,
    defaultValue,
    onChange,
    onBlur,
    onFocus,
    onKeyDown,
    placeholder,
    maxLength,
    showCount = false,
    inputMode,
    autoComplete,
    loading = false,
    ...rest
  }, ref) => {
    const inputId = id || `input-${Math.random().toString(36).slice(2, 9)}`;
    const errorId = error ? `${inputId}-error` : undefined;
    const hintId = hint && !error ? `${inputId}-hint` : undefined;
    const countId = showCount && maxLength ? `${inputId}-count` : undefined;
    
    const [revealed, setRevealed] = useState(false);
    const [focused, setFocused] = useState(false);
    const currentValue = value ?? defaultValue ?? '';
    const displayLength = currentValue.length;

    const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
      const newValue = event.target.value;
      if (maxLength && newValue.length > maxLength) return;
      onChange?.(newValue, event);
    };

    const handleRevealClick = () => {
      setRevealed(!revealed);
    };

    const baseClasses = [
      'w-full rounded-md border bg-input-bg text-text-primary placeholder-input-placeholder',
      'transition-colors duration-150 ease-standard',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg-primary',
      'disabled:pointer-events-none disabled:opacity-40 disabled:bg-bg-tertiary',
      'read-only:bg-bg-tertiary read-only:cursor-default',
      SIZE_CLASSES[size],
      leadingIcon ? LEADING_ICON_OFFSET[size] : 'pl-3',
      (trailingIcon || showReveal) ? TRAILING_ICON_OFFSET[size] : 'pr-3',
      error ? 'border-danger focus-visible:ring-danger' : 'border-input-border hover:border-border focus:border-input-border-focus',
      focused && 'ring-1 ring-accent',
      loading && 'bg-bg-tertiary',
    ].filter(Boolean);

    const wrapperClasses = cn('w-full', className);

    return (
      <div className={wrapperClasses} data-testid={testId ? `${testId}-wrapper` : undefined}>
        {label && (
          <label htmlFor={inputId} className="block text-sm font-medium text-text-primary mb-1.5">
            {label}
            {rest.required && <span className="text-danger ml-0.5" aria-hidden="true">*</span>}
          </label>
        )}
        <div className="relative">
          {leadingIcon && (
            <div className={cn(
              'absolute left-0 top-1/2 -translate-y-1/2 flex items-center justify-center text-text-tertiary pointer-events-none',
              size === 'sm' && 'left-2',
              size === 'md' && 'left-3',
              size === 'lg' && 'left-3.5'
            )}>
              {leadingIcon}
            </div>
          )}
          <input
            ref={ref}
            id={inputId}
            aria-invalid={error ? 'true' : 'false'}
            aria-describedby={cn(errorId, hintId, countId)}
            aria-readonly={readOnly}
            aria-busy={loading}
            className={cn(baseClasses.join(' '))}
            type={rest.type === 'password' && !revealed ? 'password' : rest.type}
            value={value}
            defaultValue={defaultValue}
            onChange={handleChange}
            onBlur={(e) => { setFocused(false); onBlur?.(e); }}
            onFocus={(e) => { setFocused(true); onFocus?.(e); }}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            maxLength={maxLength}
            inputMode={inputMode}
            autoComplete={autoComplete}
            disabled={disabled}
            readOnly={readOnly}
            {...rest}
          />
          {showReveal && (
            <button
              type="button"
              onClick={handleRevealClick}
              className={cn(
                'absolute top-1/2 -translate-y-1/2 flex items-center justify-center text-text-tertiary hover:text-text-primary transition-colors duration-150',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2',
                size === 'sm' && 'right-2 p-1',
                size === 'md' && 'right-3 p-1.5',
                size === 'lg' && 'right-3.5 p-2'
              )}
              aria-label={revealed ? '隐藏密码' : '显示密码'}
              aria-pressed={revealed}
              disabled={disabled}
            >
              {revealed ? <EyeOff size={size === 'sm' ? 14 : size === 'md' ? 16 : 20} /> : <Eye size={size === 'sm' ? 14 : size === 'md' ? 16 : 20} />}
            </button>
          )}
          {trailingIcon && !showReveal && (
            <div className={cn(
              'absolute top-1/2 -translate-y-1/2 flex items-center justify-center text-text-tertiary pointer-events-none',
              size === 'sm' && 'right-2',
              size === 'md' && 'right-3',
              size === 'lg' && 'right-3.5'
            )}>
              {trailingIcon}
            </div>
          )}
          {loading && (
            <div className="absolute right-3 top-1/2 -translate-y-1/2 text-accent" aria-hidden="true">
              <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" fill="none"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"/></svg>
            </div>
          )}
        </div>
        {error && (
          <p id={errorId} className="mt-1.5 text-xs text-danger flex items-center gap-1" role="alert">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            {error}
          </p>
        )}
        {hint && !error && (
          <p id={hintId} className="mt-1.5 text-xs text-text-tertiary">{hint}</p>
        )}
        {showCount && maxLength && (
          <p id={countId} className={cn('mt-1.5 text-xs text-right', displayLength > maxLength * 0.9 ? 'text-warning' : 'text-text-tertiary')}>
            {displayLength} / {maxLength}
          </p>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';

export type { InputProps };