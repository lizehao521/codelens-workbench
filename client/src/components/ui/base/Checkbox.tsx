// Checkbox - 复选框组件
import { forwardRef, useState, type ChangeEvent } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps } from '../types';
import { Check } from 'lucide-react';

export interface CheckboxProps extends BaseComponentProps, Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
  description?: string;
  indeterminate?: boolean;
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (checked: boolean, event: ChangeEvent<HTMLInputElement>) => void;
}

const SIZE_CLASSES: Record<string, string> = {
  sm: 'h-3.5 w-3.5',
  md: 'h-4.5 w-4.5',
  lg: 'h-5 w-5',
};

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  (
    {
      label,
      description,
      indeterminate = false,
      checked,
      defaultChecked,
      onChange,
      className,
      disabled,
      size = 'md',
      ...rest
    },
    ref,
  ) => {
    const [isChecked, setIsChecked] = useState(defaultChecked ?? false);
    const isControlled = checked !== undefined;
    const currentChecked = isControlled ? checked : isChecked;

    const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
      if (!disabled) {
        setIsChecked(event.target.checked);
        onChange?.(event.target.checked, event);
      }
    };

    return (
      <div className={cn('flex items-center gap-2', className, disabled && 'opacity-50 cursor-not-allowed')}>
        <input
          type="checkbox"
          ref={ref}
          id={id}
          name={name}
          checked={isChecked}
          defaultChecked={defaultChecked}
          onChange={handleChange}
          disabled={disabled}
          className={cn(
            'h-4 w-4 rounded border border-input text-text-primary',
            'focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1',
            'checked:bg-accent checked:border-accent',
            size === 'sm' && 'h-3.5 w-3.5',
            size === 'md' && 'h-4.5 w-4.5',
            size === 'lg' && 'h-5 w-5',
            disabled && 'opacity-50 cursor-not-allowed',
            indeterminate && 'bg-accent border-accent'
          )}
          {...rest}
        />
        {label || description && (
          <label htmlFor={id || selectId} className="text-sm cursor-pointer">
            {label}
            {description && <span className="ml-1 text-xs text-text-secondary">{description}</span>}
          </label>
        )}
      </div>
    );
  }
);

Checkbox.displayName = 'Checkbox';

export type { CheckboxProps };
