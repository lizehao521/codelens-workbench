// Select - 下拉选择组件
import { forwardRef, useState, useRef, useCallback, type ChangeEvent } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps } from '../types';
import type { SelectOption } from '../types';
import { ChevronDown, X, Search } from 'lucide-react';

export interface SelectOption {
  value: string | number;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends BaseComponentProps, Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  label?: string;
  options: SelectOption[];
  value?: string | string[];
  onChange?: (value: string | string[]) => void;
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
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
    },
    ref,
  ) => {
    const selectId = id || `select-${Math.random().toString(36).slice(2, 9)}`;
    const currentValue = value ?? defaultValue ?? (multiple ? [] : '');
    const isArrayValue = Array.isArray(currentValue);
    const selectedValues = isArrayValue
      ? currentValue
      : currentValue
      ? [currentValue]
      : [];

    return (
      <div className={cn('relative w-full', className)} data-testid={testId}>
        <label
          htmlFor={selectId}
          className={cn(
            'block text-sm font-medium text-text-primary',
            disabled && 'text-text-tertiary',
            error && 'text-danger'
          )}
        >
          {label}
          {error && <span className="text-xs text-danger">{error}</span>}
        </label>
        <div className="relative w-full">
          <select
            id={selectId}
            ref={ref}
            disabled={disabled}
            multiple={multiple}
            value={currentValue}
            onChange={(event) => onChange?.(event.target.value, event)}
            className={cn(
              'block w-full px-3 py-2 text-sm text-text-primary bg-bg-surface border border-input rounded-md focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:opacity-50 cursor-not-allowed',
              size === 'sm' && 'h-7 px-2',
              size === 'md' && 'h-9 px-3',
              size === 'lg' && 'h-11 px-4',
              error && 'border-danger focus-visible:ring-danger'
            )}
          >
            {options.map(opt => (
              <option key={opt.value} value={opt.value as string}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>
    );
  }
);

Select.displayName = 'Select';

export type { SelectOption };