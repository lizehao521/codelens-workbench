// Checkbox / Radio / Switch / Label / FormField - 表单基础组件
// 设计原则：零裸色值、Design Tokens 优先、完整无障碍、受控/非受控双模式

import { forwardRef, useId, type ChangeEvent, type InputHTMLAttributes, type LabelHTMLAttributes } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps, InteractiveComponentProps } from '../types';
import { Check, Minus } from 'lucide-react';

// ============================================================
// Checkbox
// ============================================================

export interface CheckboxProps extends BaseComponentProps, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>, InteractiveComponentProps {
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
  lg: 'h-5.5 w-5.5',
};

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  ({
    label,
    description,
    indeterminate = false,
    checked,
    defaultChecked = false,
    size = 'md',
    className,
    disabled,
    testId,
    id,
    onChange,
    required,
    ...rest
  }, ref) => {
    const inputId = id || useId();
    const descriptionId = description ? `${inputId}-desc` : undefined;
    const [focused, setFocused] = useState(false);
    const isControlled = checked !== undefined;
    const [uncontrolledChecked, setUncontrolledChecked] = useState(defaultChecked);
    const isChecked = isControlled ? checked : uncontrolledChecked;

    const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
      const newChecked = event.target.checked;
      if (!isControlled) setUncontrolledChecked(newChecked);
      onChange?.(newChecked, event);
    };

    const baseClasses = [
      'relative flex items-center justify-center border rounded',
      'transition-all duration-150 ease-standard',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg-primary',
      'disabled:pointer-events-none disabled:opacity-40 disabled:cursor-not-allowed',
      CHECKBOX_SIZE_CLASSES[size],
      indeterminate ? 'bg-accent border-accent' : isChecked ? 'bg-accent border-accent' : 'border-border bg-transparent',
      'hover:!border-accent',
      focused && 'ring-1 ring-accent',
    ].filter(Boolean);

    const wrapperClasses = cn('inline-flex items-start gap-2 cursor-pointer', className);
    const labelClasses = cn('text-sm text-text-primary', disabled && 'text-text-tertiary cursor-not-allowed');

    return (
      <label className={wrapperClasses} data-testid={testId ? `${testId}-wrapper` : undefined}>
        <div className="relative flex-shrink-0">
          <input
            ref={ref}
            type="checkbox"
            id={inputId}
            aria-describedby={descriptionId}
            aria-checked={indeterminate ? 'mixed' : isChecked}
            checked={isChecked}
            onChange={handleChange}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            disabled={disabled}
            required={required}
            className="sr-only"
            {...rest}
          />
          <div
            className={cn(baseClasses.join(' '))}
            aria-hidden="true"
          >
            {indeterminate ? (
              <Minus size={size === 'sm' ? 10 : size === 'md' ? 12 : 14} className="text-text-on-accent" />
            ) : isChecked ? (
              <Check size={size === 'sm' ? 10 : size === 'md' ? 12 : 14} className="text-text-on-accent" />
            ) : null}
          </div>
        </div>
        {(label || description) && (
          <div className="min-w-0">
            {label && <span className={labelClasses}>{label}</span>}
            {description && (
              <p id={descriptionId} className="mt-0.5 text-xs text-text-tertiary">{description}</p>
            )}
          </div>
        )}
      </label>
    );
  }
);

Checkbox.displayName = 'Checkbox';

// ============================================================
// Radio / RadioGroup
// ============================================================

export interface RadioProps extends BaseComponentProps, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>, InteractiveComponentProps {
  /** 选项值 */
  value: string;
  /** 标签 */
  label?: string;
  /** 描述 */
  description?: string;
  /** 当前选中的值（受控） */
  checked?: boolean;
  /** 变更处理 */
  onChange?: (value: string, event: ChangeEvent<HTMLInputElement>) => void;
}

export const Radio = forwardRef<HTMLInputElement, RadioProps>(
  ({
    value,
    label,
    description,
    checked = false,
    size = 'md',
    className,
    disabled,
    testId,
    id,
    onChange,
    required,
    name,
    ...rest
  }, ref) => {
    const inputId = id || useId();
    const descriptionId = description ? `${inputId}-desc` : undefined;
    const [focused, setFocused] = useState(false);
    const radioName = name || `radio-${useId()}`;

    const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
      onChange?.(value, event);
    };

    const baseClasses = [
      'relative flex items-center justify-center border rounded-full',
      'transition-all duration-150 ease-standard',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg-primary',
      'disabled:pointer-events-none disabled:opacity-40 disabled:cursor-not-allowed',
      CHECKBOX_SIZE_CLASSES[size],
      checked ? 'border-accent' : 'border-border',
      'hover:!border-accent',
      focused && 'ring-1 ring-accent',
    ].filter(Boolean);

    const wrapperClasses = cn('inline-flex items-start gap-2 cursor-pointer', className);
    const labelClasses = cn('text-sm text-text-primary', disabled && 'text-text-tertiary cursor-not-allowed');

    return (
      <label className={wrapperClasses} data-testid={testId ? `${testId}-wrapper` : undefined}>
        <div className="relative flex-shrink-0">
          <input
            ref={ref}
            type="radio"
            id={inputId}
            name={radioName}
            value={value}
            aria-describedby={descriptionId}
            aria-checked={checked}
            checked={checked}
            onChange={handleChange}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            disabled={disabled}
            required={required}
            className="sr-only"
            {...rest}
          />
          <div className={cn(baseClasses.join(' '))} aria-hidden="true">
            {checked && (
              <div className={cn(
                'rounded-full bg-accent transition-transform duration-150',
                size === 'sm' && 'h-2 w-2',
                size === 'md' && 'h-2.5 w-2.5',
                size === 'lg' && 'h-3 w-3'
              )} />
            )}
          </div>
        </div>
        {(label || description) && (
          <div className="min-w-0">
            {label && <span className={labelClasses}>{label}</span>}
            {description && (
              <p id={descriptionId} className="mt-0.5 text-xs text-text-tertiary">{description}</p>
            )}
          </div>
        )}
      </label>
    );
  }
);

Radio.displayName = 'Radio';

export interface RadioGroupProps extends BaseComponentProps {
  /** 选项数组 */
  options: Array<{ value: string; label: string; description?: string; disabled?: boolean }>;
  /** 当前选中的值（受控） */
  value?: string;
  /** 默认值（非受控） */
  defaultValue?: string;
  /** 标签 */
  label?: string;
  /** 错误信息 */
  error?: string;
  /** 提示 */
  hint?: string;
  /** 方向 */
  direction?: 'vertical' | 'horizontal';
  /** 尺寸 */
  size?: 'sm' | 'md' | 'lg';
  /** 变更处理 */
  onChange?: (value: string) => void;
  /** name 属性 */
  name?: string;
  /** 必填 */
  required?: boolean;
}

export function RadioGroup({
  options,
  value,
  defaultValue,
  label,
  error,
  hint,
  direction = 'vertical',
  size = 'md',
  className,
  testId,
  onChange,
  name,
  required,
  ...rest
}: RadioGroupProps) {
  const groupId = useId();
  const groupName = name || `radiogroup-${groupId}`;
  const errorId = error ? `${groupId}-error` : undefined;
  const hintId = hint && !error ? `${groupId}-hint` : undefined;
  const isControlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue || '');
  const currentValue = isControlled ? value : uncontrolledValue;

  const handleChange = (newValue: string) => {
    if (!isControlled) setUncontrolledValue(newValue);
    onChange?.(newValue);
  };

  const wrapperClasses = cn('w-full', className);
  const directionClasses = direction === 'horizontal' ? 'flex flex-wrap gap-4' : 'space-y-2';

  return (
    <fieldset className={wrapperClasses} data-testid={testId} {...rest}>
      {label && (
        <legend className="text-sm font-medium text-text-primary mb-2">
          {label}
          {required && <span className="text-danger ml-0.5" aria-hidden="true">*</span>}
        </legend>
      )}
      <div className={directionClasses} role="radiogroup" aria-labelledby={label ? undefined : groupId} aria-describedby={cn(errorId, hintId)} aria-required={required}>
        {options.map((opt, index) => (
          <Radio
            key={opt.value}
            value={opt.value}
            label={opt.label}
            description={opt.description}
            checked={currentValue === opt.value}
            disabled={opt.disabled}
            size={size}
            name={groupName}
            onChange={handleChange}
            required={required && index === 0}
          />
        ))}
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
    </fieldset>
  );
}

RadioGroup.displayName = 'RadioGroup';

// ============================================================
// Switch
// ============================================================

export interface SwitchProps extends BaseComponentProps, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>, InteractiveComponentProps {
  /** 标签 */
  label?: string;
  /** 描述 */
  description?: string;
  /** 值（受控） */
  checked?: boolean;
  /** 默认值（非受控） */
  defaultChecked?: boolean;
  /** 尺寸 */
  size?: 'sm' | 'md' | 'lg';
  /** 变更处理 */
  onChange?: (checked: boolean, event: ChangeEvent<HTMLInputElement>) => void;
}

const SWITCH_SIZE_CLASSES: Record<string, { track: string; thumb: string }> = {
  sm: { track: 'w-8 h-4.5', thumb: 'h-3.5 w-3.5 translate-x-4.5' },
  md: { track: 'w-10 h-5.5', thumb: 'h-4.5 w-4.5 translate-x-5.5' },
  lg: { track: 'w-12 h-6.5', thumb: 'h-5.5 w-5.5 translate-x-6.5' },
};

export const Switch = forwardRef<HTMLInputElement, SwitchProps>(
  ({
    label,
    description,
    checked,
    defaultChecked = false,
    size = 'md',
    className,
    disabled,
    testId,
    id,
    onChange,
    required,
    ...rest
  }, ref) => {
    const inputId = id || useId();
    const descriptionId = description ? `${inputId}-desc` : undefined;
    const [focused, setFocused] = useState(false);
    const isControlled = checked !== undefined;
    const [uncontrolledChecked, setUncontrolledChecked] = useState(defaultChecked);
    const isChecked = isControlled ? checked : uncontrolledChecked;

    const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
      const newChecked = event.target.checked;
      if (!isControlled) setUncontrolledChecked(newChecked);
      onChange?.(newChecked, event);
    };

    const { track, thumb } = SWITCH_SIZE_CLASSES[size];

    const trackClasses = cn(
      'relative inline-flex flex-shrink-0 cursor-pointer rounded-full border-2 transition-colors duration-150',
      track,
      isChecked ? 'bg-accent border-accent' : 'bg-bg-tertiary border-border',
      'hover:opacity-80',
      disabled && 'opacity-40 cursor-not-allowed',
      focused && 'ring-2 ring-accent ring-offset-2 ring-offset-bg-primary'
    );

    const thumbClasses = cn(
      'absolute top-0.5 left-0.5 rounded-full bg-white shadow-sm transition-transform duration-150 ease-standard',
      thumb,
      isChecked && 'translate-x-full',
      disabled && 'opacity-50'
    );

    const wrapperClasses = cn('inline-flex items-center gap-2 cursor-pointer', className);
    const labelClasses = cn('text-sm text-text-primary', disabled && 'text-text-tertiary cursor-not-allowed');

    return (
      <label className={wrapperClasses} data-testid={testId ? `${testId}-wrapper` : undefined}>
        <div className="relative flex-shrink-0">
          <input
            ref={ref}
            type="checkbox"
            id={inputId}
            role="switch"
            aria-describedby={descriptionId}
            aria-checked={isChecked}
            checked={isChecked}
            onChange={handleChange}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            disabled={disabled}
            required={required}
            className="sr-only"
            {...rest}
          />
          <div className={trackClasses} aria-hidden="true">
            <div className={thumbClasses} />
          </div>
        </div>
        {(label || description) && (
          <div className="min-w-0">
            {label && <span className={labelClasses}>{label}</span>}
            {description && (
              <p id={descriptionId} className="mt-0.5 text-xs text-text-tertiary">{description}</p>
            )}
          </div>
        )}
      </label>
    );
  }
);

Switch.displayName = 'Switch';

// ============================================================
// Label
// ============================================================

export interface LabelProps extends BaseComponentProps, LabelHTMLAttributes<HTMLLabelElement> {
  /** 是否必填标记 */
  required?: boolean;
  /** 标签大小 */
  size?: 'sm' | 'md' | 'lg';
  /** 标签权重 */
  weight?: 'normal' | 'medium' | 'semibold';
}

const LABEL_SIZE_CLASSES: Record<string, string> = {
  sm: 'text-xs',
  md: 'text-sm',
  lg: 'text-base',
};

const LABEL_WEIGHT_CLASSES: Record<string, string> = {
  normal: 'font-normal',
  medium: 'font-medium',
  semibold: 'font-semibold',
};

export const Label = forwardRef<HTMLLabelElement, LabelProps>(
  ({
    required = false,
    size = 'md',
    weight = 'medium',
    className,
    testId,
    children,
    htmlFor,
    ...rest
  }, ref) => (
    <label
      ref={ref}
      htmlFor={htmlFor}
      className={cn(
        'block',
        LABEL_SIZE_CLASSES[size],
        LABEL_WEIGHT_CLASSES[weight],
        'text-text-primary',
        className
      )}
      data-testid={testId}
      {...rest}
    >
      {children}
      {required && <span className="text-danger ml-0.5" aria-hidden="true">*</span>}
    </label>
  )
);

Label.displayName = 'Label';

// ============================================================
// FormField - 表单字段包装器
// ============================================================

export interface FormFieldProps extends BaseComponentProps {
  /** 标签 */
  label?: string;
  /** 错误信息 */
  error?: string;
  /** 提示信息 */
  hint?: string;
  /** 必填标记 */
  required?: boolean;
  /** 标签大小 */
  labelSize?: 'sm' | 'md' | 'lg';
  /** 子元素（输入组件） */
  children: React.ReactNode;
  /** 标签位置 */
  labelPosition?: 'top' | 'left';
  /** 左右布局时标签宽度 */
  labelWidth?: string;
}

export function FormField({
  label,
  error,
  hint,
  required = false,
  labelSize = 'md',
  children,
  labelPosition = 'top',
  labelWidth = '120px',
  className,
  testId,
  ...rest
}: FormFieldProps) {
  const fieldId = useId();
  const errorId = error ? `${fieldId}-error` : undefined;
  const hintId = hint && !error ? `${fieldId}-hint` : undefined;

  const wrapperClasses = cn('w-full', className);

  if (labelPosition === 'left') {
    return (
      <div className={cn('flex items-start gap-4', wrapperClasses)} data-testid={testId} {...rest}>
        <label
          htmlFor={fieldId}
          className={cn(
            'shrink-0 text-text-primary',
            LABEL_SIZE_CLASSES[labelSize],
            'font-medium',
            `w-[${labelWidth}]`,
            'text-right pr-2'
          )}
        >
          {label}
          {required && <span className="text-danger ml-0.5" aria-hidden="true">*</span>}
        </label>
        <div className="flex-1 min-w-0">
          {React.cloneElement(children as React.ReactElement, {
            id: fieldId,
            'aria-describedby': cn(errorId, hintId),
            'aria-invalid': error ? 'true' : 'false',
            'aria-required': required,
          })}
          {error && (
            <p id={errorId} className="mt-1.5 text-xs text-danger flex items-center gap-1" role="alert">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
              {error}
            </p>
          )}
          {hint && !error && (
            <p id={hintId} className="mt-1.5 text-xs text-text-tertiary">{hint}</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={wrapperClasses} data-testid={testId} {...rest}>
      {label && (
        <label
          htmlFor={fieldId}
          className={cn(
            'block text-text-primary',
            LABEL_SIZE_CLASSES[labelSize],
            'font-medium mb-1.5'
          )}
        >
          {label}
          {required && <span className="text-danger ml-0.5" aria-hidden="true">*</span>}
        </label>
      )}
      {React.cloneElement(children as React.ReactElement, {
        id: fieldId,
        'aria-describedby': cn(errorId, hintId),
        'aria-invalid': error ? 'true' : 'false',
        'aria-required': required,
      })}
      {error && (
        <p id={errorId} className="mt-1.5 text-xs text-danger flex items-center gap-1" role="alert">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          {error}
        </p>
      )}
      {hint && !error && (
        <p id={hintId} className="mt-1.5 text-xs text-text-tertiary">{hint}</p>
      )}
    </div>
  );
}

FormField.displayName = 'FormField';

// 导入 useState 用于内部状态
import { useState } from 'react';

export type { CheckboxProps, RadioProps, RadioGroupProps, SwitchProps, LabelProps, FormFieldProps };