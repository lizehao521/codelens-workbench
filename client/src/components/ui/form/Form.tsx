// Form / FieldArray / FieldGroup - 表单组合组件
// 设计原则：零裸色值、Design Tokens 优先、完整无障碍、受控/非受控双模式、验证集成

import { useState, useCallback, useMemo, type ReactNode, type FormEvent } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps, FormValues, FieldValue, FormSubmitHandler, FieldValidator, FieldError } from '../types';

// ============================================================
// Form Context
// ============================================================

interface FormContextValue {
  values: FormValues;
  errors: Record<string, FieldError>;
  touched: Record<string, boolean>;
  dirty: Record<string, boolean>;
  submitting: boolean;
  validating: boolean;
  setFieldValue: (name: string, value: FieldValue) => void;
  setFieldError: (name: string, error: string | undefined) => void;
  setFieldTouched: (name: string, touched: boolean) => void;
  validateField: (name: string) => Promise<boolean>;
  validateAll: () => Promise<boolean>;
  resetForm: (values?: FormValues) => void;
  submitForm: () => Promise<void>;
  registerField: (name: string, validator?: FieldValidator) => void;
  unregisterField: (name: string) => void;
}

const FormContext = createContext<FormContextValue | null>(null);

function useFormContext() {
  const context = useContext(FormContext);
  if (!context) {
    throw new Error('Form 组件必须在 FormProvider 内使用');
  }
  return context;
}

// ============================================================
// Form
// ============================================================

export interface FormProps extends BaseComponentProps {
  /** 初始值 */
  initialValues?: FormValues;
  /** 验证规则 */
  validate?: (values: FormValues) => Record<string, string> | Promise<Record<string, string>>;
  /** 提交处理 */
  onSubmit: FormSubmitHandler;
  /** 提交失败处理 */
  onError?: (errors: Record<string, string>) => void;
  /** 子元素 */
  children: ReactNode;
  /** 是否在提交时验证 */
  validateOnSubmit?: boolean;
  /** 是否在变化时验证 */
  validateOnChange?: boolean;
  /** 是否在失焦时验证 */
  validateOnBlur?: boolean;
}

export function Form({ initialValues = {}, validate, onSubmit, onError, children, validateOnSubmit = true, validateOnChange = true, validateOnBlur = true, testId, className }: FormProps) {
  const [values, setValues] = useState<FormValues>(initialValues);
  const [errors, setErrors] = useState<Record<string, FieldError>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validators, setValidators] = useState<Record<string, FieldValidator>>({});

  const runValidation = useCallback(async (name?: string): Promise<boolean> => {
    if (!validate) return true;
    setValidating(true);
    try {
      const validationErrors = await validate(values);
      if (name) {
        const error = validationErrors[name];
        setErrors(prev => ({ ...prev, [name]: error ? { message: error } : undefined }));
        return !error;
      } else {
        const errorObj: Record<string, FieldError> = {};
        Object.keys(validationErrors).forEach(key => {
          errorObj[key] = { message: validationErrors[key] };
        });
        setErrors(errorObj);
        return Object.keys(validationErrors).length === 0;
      }
    } finally {
      setValidating(false);
    }
  }, [validate, values]);

  const setFieldValue = useCallback((name: string, value: FieldValue) => {
    setValues(prev => ({ ...prev, [name]: value }));
    setDirty(prev => ({ ...prev, [name]: true }));
    if (validateOnChange) {
      runValidation(name);
    }
  }, [validateOnChange, runValidation]);

  const setFieldError = useCallback((name: string, error: string | undefined) => {
    setErrors(prev => ({ ...prev, [name]: error ? { message: error } : undefined }));
  }, []);

  const setFieldTouched = useCallback((name: string, isTouched: boolean) => {
    setTouched(prev => ({ ...prev, [name]: isTouched }));
    if (isTouched && validateOnBlur) {
      runValidation(name);
    }
  }, [validateOnBlur, runValidation]);

  const validateField = useCallback(async (name: string) => {
    if (!validate) return true;
    const validationErrors = await validate(values);
    const error = validationErrors[name];
    setErrors(prev => ({ ...prev, [name]: error ? { message: error } : undefined }));
    return !error;
  }, [validate, values]);

  const validateAll = useCallback(async () => runValidation(), [runValidation]);

  const resetForm = useCallback((newValues?: FormValues) => {
    setValues(newValues || initialValues);
    setErrors({});
    setTouched({});
    setDirty({});
  }, [initialValues]);

  const submitForm = useCallback(async () => {
    setSubmitting(true);
    try {
      let isValid = true;
      if (validateOnSubmit) {
        isValid = await runValidation();
      }
      if (isValid) {
        await onSubmit(values);
      } else if (onError) {
        const validationErrors = await validate(values);
        onError(validationErrors);
      }
    } finally {
      setSubmitting(false);
    }
  }, [validateOnSubmit, runValidation, onSubmit, onError, validate, values]);

  const registerField = useCallback((name: string, validator?: FieldValidator) => {
    setValidators(prev => ({ ...prev, [name]: validator }));
  }, []);

  const unregisterField = useCallback((name: string) => {
    setValidators(prev => { const next = { ...prev }; delete next[name]; return next; });
  }, []);

  const contextValue = useMemo(() => ({
    values, errors, touched, dirty, submitting, validating,
    setFieldValue, setFieldError, setFieldTouched,
    validateField, validateAll, resetForm, submitForm,
    registerField, unregisterField,
  }), [values, errors, touched, dirty, submitting, validating, runValidation]);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    submitForm();
  };

  return (
    <FormContext.Provider value={contextValue}>
      <form onSubmit={handleSubmit} className={cn('w-full', className)} data-testid={testId} noValidate>
        {children}
      </form>
    </FormContext.Provider>
  );
}

Form.displayName = 'Form';

// ============================================================
// useForm Hook
// ============================================================

export function useForm() {
  return useFormContext();
}

// ============================================================
// Field
// ============================================================

export interface FieldProps extends BaseComponentProps {
  /** 字段名 */
  name: string;
  /** 标签 */
  label?: string;
  /** 错误信息（手动覆盖） */
  error?: string;
  /** 提示信息 */
  hint?: string;
  /** 必填 */
  required?: boolean;
  /** 子元素渲染函数 */
  children: (field: {
    value: FieldValue;
    error: string | undefined;
    touched: boolean;
    dirty: boolean;
    onChange: (value: FieldValue) => void;
    onBlur: () => void;
    onFocus: () => void;
  }) => ReactNode;
  /** 验证器 */
  validate?: FieldValidator;
}

export function Field({ name, label, error: manualError, hint, required, children, validate, testId }: FieldProps) {
  const { values, errors, touched, dirty, setFieldValue, setFieldError, setFieldTouched, registerField, unregisterField } = useFormContext();
  
  const value = values[name];
  const error = manualError || errors[name]?.message;
  const isTouched = touched[name];
  const isDirty = dirty[name];

  // 注册/注销验证器
  useEffect(() => {
    if (validate) registerField(name, validate);
    return () => unregisterField(name);
  }, [name, validate, registerField, unregisterField]);

  const handleChange = (newValue: FieldValue) => setFieldValue(name, newValue);
  const handleBlur = () => setFieldTouched(name, true);
  const handleFocus = () => setFieldTouched(name, false);

  const fieldProps = {
    value,
    error,
    touched: isTouched,
    dirty: isDirty,
    onChange: handleChange,
    onBlur: handleBlur,
    onFocus: handleFocus,
  };

  return (
    <div className={cn('w-full', testId && `data-[testid=${testId}]`)} data-testid={testId}>
      {label && (
        <label htmlFor={name} className="block text-sm font-medium text-text-primary mb-1.5">
          {label}
          {required && <span className="text-danger ml-0.5" aria-hidden="true">*</span>}
        </label>
      )}
      {children(fieldProps)}
      {error && isTouched && (
        <p className="mt-1.5 text-xs text-danger flex items-center gap-1" role="alert">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          {error}
        </p>
      )}
      {hint && !error && (
        <p className="mt-1.5 text-xs text-text-tertiary">{hint}</p>
      )}
    </div>
  );
}

Field.displayName = 'Field';

// ============================================================
// FieldArray
// ============================================================

export interface FieldArrayProps extends BaseComponentProps {
  /** 数组字段名 */
  name: string;
  /** 子元素渲染函数 */
  children: (fields: {
    fields: Array<{ id: string; name: string }>;
    append: (value: FormValues) => void;
    prepend: (value: FormValues) => void;
    remove: (index: number) => void;
    insert: (index: number, value: FormValues) => void;
    move: (from: number, to: number) => void;
    swap: (indexA: number, indexB: number) => void;
  }) => ReactNode;
  /** 初始值 */
  initialValue?: FormValues[];
}

export function FieldArray({ name, children, initialValue = [], testId }: FieldArrayProps) {
  const { values, setFieldValue } = useFormContext();
  const arrayValue = (values[name] as FormValues[]) || initialValue;
  const [localFields, setLocalFields] = useState(arrayValue.map((v, i) => ({ id: `${name}-${i}-${Date.now()}`, ...v })));

  // 同步外部值
  useEffect(() => {
    setLocalFields(arrayValue.map((v, i) => ({ id: `${name}-${i}-${Date.now()}`, ...v })));
  }, [arrayValue, name]);

  const syncToForm = (newFields: typeof localFields) => {
    setLocalFields(newFields);
    setFieldValue(name, newFields.map(f => { const { id, ...rest } = f; return rest; }));
  };

  const append = (value: FormValues) => syncToForm([...localFields, { id: `${name}-${Date.now()}`, ...value }]);
  const prepend = (value: FormValues) => syncToForm([{ id: `${name}-${Date.now()}`, ...value }, ...localFields]);
  const remove = (index: number) => syncToForm(localFields.filter((_, i) => i !== index));
  const insert = (index: number, value: FormValues) => syncToForm([...localFields.slice(0, index), { id: `${name}-${Date.now()}`, ...value }, ...localFields.slice(index)]);
  const move = (from: number, to: number) => {
    const newFields = [...localFields];
    const [removed] = newFields.splice(from, 1);
    newFields.splice(to, 0, removed);
    syncToForm(newFields);
  };
  const swap = (indexA: number, indexB: number) => {
    const newFields = [...localFields];
    [newFields[indexA], newFields[indexB]] = [newFields[indexB], newFields[indexA]];
    syncToForm(newFields);
  };

  return (
    <div data-testid={testId}>
      {children({
        fields: localFields.map((f, i) => ({ id: f.id, name: `${name}[${i}]` })),
        append, prepend, remove, insert, move, swap,
      })}
    </div>
  );
}

FieldArray.displayName = 'FieldArray';

// ============================================================
// FieldGroup
// ============================================================

export interface FieldGroupProps extends BaseComponentProps {
  /** 标题 */
  title?: string;
  /** 描述 */
  description?: string;
  /** 子元素 */
  children: ReactNode;
  /** 可折叠 */
  collapsible?: boolean;
  /** 默认展开 */
  defaultOpen?: boolean;
}

export function FieldGroup({ title, description, children, collapsible = false, defaultOpen = true, testId, className }: FieldGroupProps) {
  const [open, setOpen] = useState(defaultOpen);

  if (!collapsible) {
    return (
      <fieldset className={cn('w-full border border-border rounded-lg', className)} data-testid={testId}>
        {(title || description) && (
          <legend className="px-4 py-2 border-b border-border">
            {title && <span className="font-medium text-text-primary">{title}</span>}
            {description && <p className="text-sm text-text-secondary mt-0.5">{description}</p>}
          </legend>
        )}
        <div className="p-4">{children}</div>
      </fieldset>
    );
  }

  return (
    <fieldset className={cn('w-full border border-border rounded-lg overflow-hidden', className)} data-testid={testId}>
      <legend className="flex items-center justify-between px-4 py-2 border-b border-border cursor-pointer" onClick={() => setOpen(!open)}>
        <div>
          {title && <span className="font-medium text-text-primary">{title}</span>}
          {description && <p className="text-sm text-text-secondary mt-0.5">{description}</p>}
        </div>
        <ChevronDown size={16} className={cn('text-text-tertiary transition-transform duration-150', open && 'rotate-180')} />
      </legend>
      <div className={cn('transition-all duration-200 ease-standard overflow-hidden', open ? 'max-h-[1000px] opacity-100' : 'max-h-0 opacity-0')}>
        <div className="p-4">{children}</div>
      </div>
    </fieldset>
  );
}

FieldGroup.displayName = 'FieldGroup';

// 需要导入 createContext, useContext, useEffect
import { createContext, useContext, useEffect } from 'react';

export type { FormProps, FieldProps, FieldArrayProps, FieldGroupProps };