// Checkbox / Radio / Switch / Label / FormField - 表单基础组件
// 设计原则：零裸色值、Design Tokens 优先、完整无障碍、受控/非受控双模式

import { forwardRef, useState, type ChangeEvent, type InputHTMLAttributes, type LabelHTMLAttributes } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps } from '../types';
import { Check, Minus } from 'lucide-react';

// ============================================================
// Checkbox
// ============================================================

export interface CheckboxProps extends BaseComponentProps, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** 标签 */
  label?: string;
  /** 描述/提示 */
  description?: string;
  /** 不确定状态 */
  indeterminate?: boolean;
  /** 值（受控） */
  checked?: boolean;
  /** 默认值（非受控） */
  defaultChecked?: boolean;
  /** 变更处理 */
  onChange?: (checked: boolean, event: ChangeEvent<HTMLInputElement>) => void;
}

const CHECKBOX_SIZE_CLASSES: Record<string, string> = {
  sm: 'h-3.5 w-3.5',
  md: 'h-4.5 w-4.5',
  lg: 'h-5 w-5',
};

const CHECKBOX_VARIANT_CLASSES: Record<string, string> = {
  default: 'border-input bg-transparent text-text-primary hover:bg-accent/5 focus-visible:ring-accent focus-visible:ring-1',
  secondary: 'bg-bg-tertiary text-text-secondary border-border hover:bg-bg-secondary-active',
  destructive: 'text-danger border-danger/50 hover:bg-danger-subtle active:bg-danger-subtle',
};

export function Checkbox({
  className,
  checked,
  defaultChecked,
  disabled,
  onChange,
  label,
  description,
  indeterminate,
  size = 'md',
  ...rest
}: CheckboxProps) {
  const [isChecked, setIsChecked] = useState<boolean>(defaultChecked ?? false);
  const isControlled = checked !== undefined;
  const isCheckedValue = isChecked ? checked : isChecked;

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (!isChecked) {
      setIsChecked(event.target.checked);
    }
    onChange?.(event.target.checked, event);
  };

  return (
    <div
      className={cn(
        'flex items-center gap-2',
        disabled && 'opacity-50 cursor-not-allowed',
        className
      )}
    >
      <input
        type="checkbox"
        checked={isCheckedValue}
        onChange={handleChange}
        disabled={disabled}
        className={cn(
          'w-4 h-4 shrink-0 rounded border border-input text-accent ring-offset-background focus:ring-2 focus:ring-accent focus:ring-offset-2 dark:ring-offset-bg-surface disabled:border-disabled disabled:text-text-disabled disabled:bg-bg-tertiary',
          CHECKBOX_SIZE_CLASSES[size]
        )}
      />
      {label && (
        <label className="text-sm leading-none cursor-pointer select-none truncate">
          {label}
          {description && (
            <span className="ml-1 text-xs text-text-secondary">{description}</span>
          )}
        </label>
      )}
    </div>
  );
}

Checkbox.displayName = 'Checkbox';

// ============================================================
// Radio
// ============================================================

export interface RadioProps extends BaseComponentProps, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** 标签 */
  label?: string;
  /** 描述/提示 */
  description?: string;
  /** 值 */
  value?: string;
  /** 值（受控） */
  checked?: boolean;
  /** 默认值（非受控） */
  defaultChecked?: boolean;
  /** 变更处理 */
  onChange?: (checked: boolean, event: ChangeEvent<HTMLInputElement>) => void;
}

const RADIO_SIZE_CLASSES: Record<string, string> = {
  sm: 'h-3.5 w-3.5',
  md: 'h-4.5 w-4.5',
  lg: 'h-5 w-5',
};

const RADIO_VARIANT_CLASSES: Record<string, string> = {
  default: 'text-accent border-accent hover:bg-accent/5',
  secondary: 'text-text-secondary border-border hover:bg-bg-tertiary',
};

export function Radio({
  className,
  checked,
  defaultChecked,
  disabled,
  onChange,
  label,
  description,
  value,
  size = 'md',
  ...rest
}: RadioProps) {
  const [isChecked, setIsChecked] = useState<boolean>(defaultChecked ?? false);
  const isControlled = checked !== undefined;
  const isCheckedValue = isChecked ? checked : isChecked;

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (!isChecked) {
      setIsChecked(event.target.checked);
    }
    onChange?.(event.target.checked, event);
  };

  return (
    <label
      className={cn(
        'flex items-center gap-2 cursor-pointer',
        disabled && 'opacity-50 cursor-not-allowed',
        className
      )}
    >
      <input
        type="radio"
        name={value}
        checked={isCheckedValue}
        onChange={handleChange}
        disabled={disabled}
        className={cn(
          'w-4 h-4 shrink-0 rounded-full border border-input text-accent',
          CHECKBOX_SIZE_CLASSES[size],
          disabled && 'border-disabled disabled:bg-bg-tertiary disabled:text-text-disabled',
          CHECKBOX_VARIANT_CLASSES[variant === 'destructive' ? 'destructive' : 'default']
        )}
      />
      <div className="relative -mt-0.5">
        <div className={cn(
          'h-4 w-4 rounded-full border-current transition-all duration-200',
          isChecked ? 'bg-current ring-offset-2 ring-2 ring-offset-bg' : 'bg-transparent'
        )} />
      </div>
      {label && (
        <label className="text-sm leading-none cursor-pointer select-none truncate">
          {label}
          {description && (
            <span className="ml-1 text-xs text-text-secondary">{description}</span>
          )}
        </label>
      )}
    </label>
  );
}

Radio.displayName = 'Radio';

// ============================================================
// Switch
// ============================================================

export interface SwitchProps extends BaseComponentProps, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** 标签 */
  label?: string;
  /** 描述/提示 */
  description?: string;
  /** 值（受控） */
  checked?: boolean;
  /** 默认值（非受控） */
  defaultChecked?: boolean;
  /** 变更处理 */
  onChange?: (checked: boolean, event: ChangeEvent<HTMLInputElement>) => void;
}

const SWITCH_SIZE_CLASSES: Record<string, string> = {
  sm: 'h-5 w-9',
  md: 'h-6 w-11',
  lg: 'h-7 w-14',
};

const SWITCH_VARIANT_CLASSES: Record<string, string> = {
  default: 'border-input bg-transparent text-text-primary hover:bg-accent/5',
  secondary: 'bg-transparent text-text-secondary border-border hover:bg-bg-tertiary',
  danger: 'border-danger text-danger hover:bg-danger-subtle active:bg-danger-subtle/50',
};

export function Switch({
  className,
  checked,
  defaultChecked,
  disabled,
  onChange,
  label,
  description,
  size = 'md',
  ...rest
}: SwitchProps) {
  const [isChecked, setIsChecked] = useState<boolean>(defaultChecked ?? false);
  const isControlled = checked !== undefined;
  const isCheckedValue = isChecked ? checked : isChecked;

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (!isChecked) {
      setIsChecked(event.target.checked);
    }
    onChange?.(event.target.checked, event);
  };

  return (
    <label
      className={cn(
        'flex items-center gap-2',
        disabled && 'opacity-50 cursor-not-allowed',
        className
      )}
    >
      <div
        className={cn(
          'relative inline-block w-full cursor-pointer',
          SWITCH_SIZE_CLASSES[size],
          isChecked ? 'bg-accent' : 'border border-input',
          disabled && 'bg-bg-tertiary border-disabled'
        )}
      >
        <input
          type="checkbox"
          checked={isCheckedValue}
          onChange={handleChange}
          disabled={disabled}
          className="sr-only peer"
        />
        <div className={`relative -mt-0.5 flex items-center justify-center ${isChecked ? 'bg-accent' : 'bg-transparent'} rounded-full transition-all duration-200`}>
          {isChecked && (
            <div className="w-4 h-4 bg-white rounded-full shadow-md" />
          )}
        </div>
      </div>
      {label && (
        <label className="text-sm leading-none cursor-pointer select-none truncate">
          {label}
          {description && (
            <span className="ml-1 text-xs text-text-secondary">{description}</span>
          )}
        </label>
      )}
    </label>
  );
}

Switch.displayName = 'Switch';

// ============================================================
// Label
// ============================================================

export interface LabelProps extends Omit<LabelHTMLAttributes<HTMLLabelElement>, 'onChange'> {
  /** 标签文本 */
  label?: string;
  /** 描述/提示 */
  description?: string;
  /** 是否必填 */
  required?: boolean;
}

export function Label({ className, label, description, required, ...rest }: LabelProps) {
  return (
    <label className={cn('text-sm font-medium text-text-primary', className)} {...rest}>
      {label}
      {description && (
        <span className="ml-1 text-xs text-text-secondary">{description}</span>
      )}
    </label>
  );
}

Label.displayName = 'Label';