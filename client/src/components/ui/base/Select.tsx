// Select - 下拉选择组件
// 设计原则：零裸色值、Design Tokens 优先、完整无障碍、支持分组、搜索

import { forwardRef, useState, useRef, useEffect, type ChangeEvent, type SelectHTMLAttributes } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps, InteractiveComponentProps, SelectOption, SelectGroup } from '../types';
import { Icon20 } from '../../primitives/Icon';
import { ChevronDown, Check, Search, X } from 'lucide-react';

export interface SelectProps extends BaseComponentProps, Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'>, InteractiveComponentProps {
  /** 关联标签 */
  label?: string;
  /** 错误信息 */
  error?: string;
  /** 提示信息 */
  hint?: string;
  /** 选项：扁平数组或分组 */
  options: (SelectOption | SelectGroup)[];
  /** 占位符 */
  placeholder?: string;
  /** 允许清空 */
  clearable?: boolean;
  /** 允许搜索 */
  searchable?: boolean;
  /** 尺寸 */
  size?: 'sm' | 'md' | 'lg';
  /** 多选 */
  multiple?: boolean;
  /** 值 */
  value?: string | string[];
  /** 默认值 */
  defaultValue?: string | string[];
  /** 变更处理 */
  onChange?: (value: string | string[], event: ChangeEvent<HTMLSelectElement>) => void;
  /** 失焦处理 */
  onBlur?: (event: React.FocusEvent<HTMLSelectElement>) => void;
  /** 聚焦处理 */
  onFocus?: (event: React.FocusEvent<HTMLSelectElement>) => void;
  /** 选项渲染自定义 */
  renderOption?: (option: SelectOption, isSelected: boolean) => React.ReactNode;
}

const SIZE_CLASSES: Record<string, string> = {
  sm: 'h-8 px-2.5 text-xs pr-8',
  md: 'h-10 px-3 text-sm pr-10',
  lg: 'h-12 px-4 text-base pr-12',
};

const SIZE_POPOVER: Record<string, string> = {
  sm: 'text-xs',
  md: 'text-sm',
  lg: 'text-base',
};

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({
    label,
    error,
    hint,
    options,
    placeholder,
    clearable = false,
    searchable = false,
    size = 'md',
    multiple = false,
    className,
    disabled,
    testId,
    id,
    value,
    defaultValue,
    onChange,
    onBlur,
    onFocus,
    renderOption,
    loading = false,
    ...rest
  }, ref) => {
    const selectId = id || `select-${Math.random().toString(36).slice(2, 9)}`;
    const errorId = error ? `${selectId}-error` : undefined;
    const hintId = hint && !error ? `${selectId}-hint` : undefined;
    const [focused, setFocused] = useState(false);
    const [open, setOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const popoverRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    
    const currentValue = value ?? defaultValue ?? (multiple ? [] : '');
    const isArrayValue = Array.isArray(currentValue);
    const selectedValues = isArrayValue ? currentValue : currentValue ? [currentValue] : [];

    // 扁平化选项
    const flatOptions: SelectOption[] = [];
    options.forEach(opt => {
      if ('options' in opt) {
        opt.options.forEach(o => flatOptions.push({ ...o, group: opt.label }));
      } else {
        flatOptions.push(opt);
      }
    });

    // 过滤选项
    const filteredOptions = searchable 
      ? flatOptions.filter(opt => 
          opt.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
          (opt.hint && opt.hint.toLowerCase().includes(searchQuery.toLowerCase()))
        )
      : flatOptions;

    const handleChange = (event: ChangeEvent<HTMLSelectElement>) => {
      const newValue = multiple 
        ? Array.from(event.target.selectedOptions).map(o => o.value)
        : event.target.value;
      onChange?.(newValue, event);
    };

    const handleClear = (event: React.MouseEvent) => {
      event.stopPropagation();
      event.preventDefault();
      onChange?.(multiple ? [] : '', event as any);
      if (triggerRef.current) triggerRef.current.focus();
    };

    const handleKeyDown = (event: React.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    // 点击外部关闭
    useEffect(() => {
      const handleClickOutside = (event: MouseEvent) => {
        if (popoverRef.current && !popoverRef.current.contains(event.target as Node) &&
            triggerRef.current && !triggerRef.current.contains(event.target as Node)) {
          setOpen(false);
        }
      };
      if (open) {
        document.addEventListener('mousedown', handleClickOutside);
      }
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [open]);

    const baseClasses = [
      'w-full rounded-md border bg-input-bg text-text-primary',
      'transition-colors duration-150 ease-standard',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg-primary',
      'disabled:pointer-events-none disabled:opacity-40 disabled:bg-bg-tertiary',
      SIZE_CLASSES[size],
      error ? 'border-danger focus-visible:ring-danger' : 'border-input-border hover:border-border focus:border-input-border-focus',
      focused && 'ring-1 ring-accent',
      loading && 'bg-bg-tertiary',
    ].filter(Boolean);

    const wrapperClasses = cn('w-full relative', className);

    const selectedOption = flatOptions.find(opt => selectedValues.includes(opt.key));
    const selectedLabel = selectedOption?.label || placeholder || '选择...';

    return (
      <div className={wrapperClasses} data-testid={testId ? `${testId}-wrapper` : undefined}>
        {label && (
          <label htmlFor={selectId} className="block text-sm font-medium text-text-primary mb-1.5">
            {label}
            {rest.required && <span className="text-danger ml-0.5" aria-hidden="true">*</span>}
          </label>
        )}
        <div className="relative">
          <button
            ref={triggerRef}
            type="button"
            id={selectId}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={`${selectId}-options`}
            aria-invalid={error ? 'true' : 'false'}
            aria-describedby={cn(errorId, hintId)}
            disabled={disabled}
            onClick={() => !disabled && setOpen(!open)}
            onKeyDown={handleKeyDown}
            className={cn(
              'w-full text-left flex items-center justify-between',
              baseClasses.join(' ')
            )}
          >
            <span className={cn('truncate flex-1', selectedOption ? 'text-text-primary' : 'text-text-tertiary')}>
              {selectedLabel}
            </span>
            {clearable && selectedOption && !disabled && (
              <button
                type="button"
                onClick={handleClear}
                className="ml-2 flex-shrink-0 p-1 text-text-tertiary hover:text-text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
                aria-label="清空选择"
              >
                <X size={size === 'sm' ? 12 : size === 'md' ? 14 : 16} />
              </button>
            )}
            <ChevronDown 
              size={size === 'sm' ? 14 : size === 'md' ? 16 : 20} 
              className={cn(
                'ml-2 flex-shrink-0 text-text-tertiary transition-transform duration-150',
                open && 'rotate-180'
              )}
              aria-hidden="true"
            />
          </button>

          {open && (
            <div
              ref={popoverRef}
              id={`${selectId}-options`}
              role="listbox"
              aria-multiselectable={multiple}
              aria-label={label}
              className={cn(
                'absolute z-[var(--c-z-dropdown)] mt-1 w-full max-h-60 overflow-auto rounded-md border border-border bg-bg-secondary shadow-overlay',
                'animate-in fade-in-0 zoom-in-95 duration-150'
              )}
            >
              {searchable && (
                <div className="p-2 border-b border-border sticky top-0 bg-bg-secondary">
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary" aria-hidden="true" />
                    <input
                      type="text"
                      placeholder="搜索..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-8 pr-3 py-1.5 text-sm rounded-md border border-border bg-input-bg text-text-primary placeholder-text-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      autoFocus
                    />
                  </div>
                </div>
              )}
              <div className="py-1" data-testid={testId}>
                {filteredOptions.length === 0 ? (
                  <div className="px-3 py-4 text-center text-sm text-text-tertiary">
                    {searchable ? '无匹配选项' : '暂无选项'}
                  </div>
                ) : (
                  filteredOptions.map((opt, index) => {
                    const isSelected = selectedValues.includes(opt.key);
                    const isDisabled = opt.disabled;
                    
                    if (renderOption) {
                      return (
                        <div
                          key={opt.key}
                          role="option"
                          aria-selected={isSelected}
                          aria-disabled={isDisabled}
                          className={cn(
                            'px-3 py-2 cursor-pointer transition-colors duration-100',
                            isSelected ? 'bg-accent-subtle text-accent' : 'text-text-primary hover:bg-bg-tertiary',
                            isDisabled && 'opacity-40 pointer-events-none'
                          )}
                          onClick={() => !isDisabled && handleOptionSelect(opt.key)}
                          onMouseEnter={() => !isDisabled && popoverRef.current?.querySelector(`[data-option-index="${index}"]`)?.scrollIntoView({ block: 'nearest' })}
                        >
                          {renderOption(opt, isSelected)}
                        </div>
                      );
                    }

                    return (
                      <div
                        key={opt.key}
                        data-option-index={index}
                        role="option"
                        aria-selected={isSelected}
                        aria-disabled={isDisabled}
                        className={cn(
                          'px-3 py-2 cursor-pointer transition-colors duration-100 flex items-center gap-2',
                          isSelected ? 'bg-accent-subtle text-accent' : 'text-text-primary hover:bg-bg-tertiary',
                          isDisabled && 'opacity-40 pointer-events-none'
                        )}
                        onClick={() => !isDisabled && handleOptionSelect(opt.key)}
                      >
                        {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                        <span className="truncate flex-1">{opt.label}</span>
                        {opt.hint && !isSelected && <span className="text-text-tertiary text-xs">{opt.hint}</span>}
                        {isSelected && <Check size={14} className="shrink-0" />}
                      </div>
                    );
                  })
                )}
              </div>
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
        {/* 隐藏的原生 select 用于表单提交 */}
        <select
          ref={ref}
          id={`${selectId}-native`}
          className="sr-only"
          aria-hidden="true"
          tabIndex={-1}
          value={isArrayValue ? currentValue[0] : currentValue}
          onChange={handleChange}
          disabled={disabled}
          multiple={multiple}
          {...rest}
        >
          {flatOptions.map(opt => (
            <option key={opt.key} value={opt.key} disabled={opt.disabled}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    );

    function handleOptionSelect(key: string) {
      if (multiple) {
        const newValues = selectedValues.includes(key)
          ? selectedValues.filter(v => v !== key)
          : [...selectedValues, key];
        onChange?.(newValues, {} as any);
      } else {
        onChange?.(key, {} as any);
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
  }
);

Select.displayName = 'Select';

export type { SelectProps, SelectOption, SelectGroup };