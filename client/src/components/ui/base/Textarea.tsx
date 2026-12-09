// Textarea - 多行文本输入组件
// 设计原则：零裸色值、Design Tokens 优先、完整无障碍、自动高度可选

import { forwardRef, useState, useRef, useEffect, type ChangeEvent, type TextareaHTMLAttributes } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps, InteractiveComponentProps } from '../types';

export interface TextareaProps extends BaseComponentProps, Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'size'>, InteractiveComponentProps {
  /** 关联标签 */
  label?: string;
  /** 错误信息 */
  error?: string;
  /** 提示信息 */
  hint?: string;
  /** 尺寸 */
  size?: 'sm' | 'md' | 'lg';
  /** 最小行数 */
  minRows?: number;
  /** 最大行数（超出滚动） */
  maxRows?: number;
  /** 自动调整高度 */
  autoResize?: boolean;
  /** 最大长度 */
  maxLength?: number;
  /** 显示字符计数 */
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
  onChange?: (value: string, event: ChangeEvent<HTMLTextAreaElement>) => void;
  /** 失焦处理 */
  onBlur?: (event: React.FocusEvent<HTMLTextAreaElement>) => void;
  /** 聚焦处理 */
  onFocus?: (event: React.FocusEvent<HTMLTextAreaElement>) => void;
}

const SIZE_PADDING: Record<string, string> = {
  sm: 'p-2',
  md: 'p-3',
  lg: 'p-4',
};

const SIZE_TEXT: Record<string, string> = {
  sm: 'text-xs',
  md: 'text-sm',
  lg: 'text-base',
};

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({
    label,
    error,
    hint,
    size = 'md',
    minRows = 3,
    maxRows,
    autoResize = false,
    maxLength,
    showCount = false,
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
    placeholder,
    loading = false,
    ...rest
  }, ref) => {
    const textareaId = id || `textarea-${Math.random().toString(36).slice(2, 9)}`;
    const errorId = error ? `${textareaId}-error` : undefined;
    const hintId = hint && !error ? `${textareaId}-hint` : undefined;
    const countId = showCount && maxLength ? `${textareaId}-count` : undefined;
    
    const [focused, setFocused] = useState(false);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const currentValue = value ?? defaultValue ?? '';
    const displayLength = currentValue.length;

    // 合并 ref
    const combinedRef = (node: HTMLTextAreaElement | null) => {
      textareaRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    };

    // 自动调整高度
    useEffect(() => {
      if (!autoResize || !textareaRef.current) return;
      const textarea = textareaRef.current;
      textarea.style.height = 'auto';
      const newHeight = Math.min(textarea.scrollHeight, maxRows ? maxRows * 24 : Number.MAX_SAFE_INTEGER);
      textarea.style.height = `${newHeight}px`;
    }, [currentValue, autoResize, maxRows]);

    const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
      const newValue = event.target.value;
      if (maxLength && newValue.length > maxLength) return;
      onChange?.(newValue, event);
    };

    const baseClasses = [
      'w-full rounded-md border bg-input-bg text-text-primary placeholder-input-placeholder font-sans resize-none',
      'transition-colors duration-150 ease-standard',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg-primary',
      'disabled:pointer-events-none disabled:opacity-40 disabled:bg-bg-tertiary',
      'read-only:bg-bg-tertiary read-only:cursor-default',
      SIZE_PADDING[size],
      SIZE_TEXT[size],
      error ? 'border-danger focus-visible:ring-danger' : 'border-input-border hover:border-border focus:border-input-border-focus',
      focused && 'ring-1 ring-accent',
      loading && 'bg-bg-tertiary',
    ].filter(Boolean);

    const wrapperClasses = cn('w-full', className);

    return (
      <div className={wrapperClasses} data-testid={testId ? `${testId}-wrapper` : undefined}>
        {label && (
          <label htmlFor={textareaId} className="block text-sm font-medium text-text-primary mb-1.5">
            {label}
            {rest.required && <span className="text-danger ml-0.5" aria-hidden="true">*</span>}
          </label>
        )}
        <div className="relative">
          <textarea
            ref={combinedRef}
            id={textareaId}
            aria-invalid={error ? 'true' : 'false'}
            aria-describedby={cn(errorId, hintId, countId)}
            aria-readonly={readOnly}
            aria-busy={loading}
            className={cn(baseClasses.join(' '))}
            minRows={minRows}
            maxRows={maxRows}
            value={value}
            defaultValue={defaultValue}
            onChange={handleChange}
            onBlur={(e) => { setFocused(false); onBlur?.(e); }}
            onFocus={(e) => { setFocused(true); onFocus?.(e); }}
            placeholder={placeholder}
            maxLength={maxLength}
            disabled={disabled}
            readOnly={readOnly}
            style={{
              minHeight: `${minRows * 1.5}rem`,
              ...(maxRows && !autoResize ? { maxHeight: `${maxRows * 1.5}rem` } : {}),
            }}
            {...rest}
          />
          {loading && (
            <div className="absolute right-3 top-3 text-accent" aria-hidden="true">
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

Textarea.displayName = 'Textarea';

export type { TextareaProps };