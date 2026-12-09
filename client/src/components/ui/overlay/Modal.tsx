// Modal / Dialog / Popover / Tooltip / DropdownMenu / ActionSheet - 浮层组件
// 设计原则：零裸色值、Design Tokens 优先、完整无障碍、Focus Trap、动效符合 reduced-motion

import { forwardRef, useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps, ComponentSize, ZIndexLayer } from '../types';
import { X, ChevronDown, Check } from 'lucide-react';
import { useFocusTrap } from '../../../hooks/useFocusTrap';
import { useClickOutside } from '../../../hooks/useClickOutside';

// ============================================================
// Modal
// ============================================================

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'max-w-[360px]',
  md: 'max-w-[480px]',
  lg: 'max-w-[640px]',
  xl: 'max-w-[960px]',
  full: 'max-w-[calc(100vw-32px)]',
};

export interface ModalProps extends BaseComponentProps {
  /** 是否打开 */
  open: boolean;
  /** 关闭回调 */
  onClose: () => void;
  /** 标题 */
  title: string;
  /** 内容 */
  children: ReactNode;
  /** 尺寸 */
  size?: ModalSize;
  /** 底部操作区 */
  footer?: ReactNode;
  /** 隐藏关闭按钮 */
  hideCloseButton?: boolean;
  /** 点击遮罩关闭 */
  closeOnOverlayClick?: boolean;
  /** ESC 关闭 */
  closeOnEscape?: boolean;
  /** 销毁而非隐藏 */
  destroyOnClose?: boolean;
  /** Z-Index 层级 */
  zIndex?: ZIndexLayer | number;
}

const FOCUSABLE_SELECTOR = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({ open, onClose, title, children, size = 'md', footer, hideCloseButton = false, closeOnOverlayClick = true, closeOnEscape = true, destroyOnClose = false, zIndex = 'modal', testId, className }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousActiveElement = useRef<HTMLElement | null>(null);
  const [mounted, setMounted] = useState(false);

  // Focus Trap
  useFocusTrap(panelRef, { enabled: open });

  // ESC 关闭 + 恢复焦点
  useEffect(() => {
    if (!open) return;
    previousActiveElement.current = document.activeElement as HTMLElement;
    
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closeOnEscape) {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const nodes = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      }
    };
    
    document.addEventListener('keydown', handleKeyDown, true);
    const timer = setTimeout(() => {
      const nodes = panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      nodes?.[0]?.focus();
    }, 0);
    
    return () => {
      clearTimeout(timer);
      document.removeEventListener('keydown', handleKeyDown, true);
      const target = previousActiveElement.current;
      if (target && target.isConnected) target.focus();
    };
  }, [open, onClose, closeOnEscape]);

  if (destroyOnClose && !open && !mounted) return null;
  if (open) setMounted(true);

  const modalContent = (
    <div
      className={cn('fixed inset-0 z-[var(--c-z-modal)] flex items-center justify-center p-4', className)}
      data-testid={testId}
    >
      <div
        className="absolute inset-0 bg-black/50 transition-opacity duration-150"
        onClick={closeOnOverlayClick ? onClose : undefined}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={hideCloseButton ? undefined : `${testId}-title`}
        className={cn(
          'relative w-full flex flex-col overflow-hidden rounded-lg border border-border',
          'bg-bg-secondary shadow-overlay',
          SIZE_CLASSES[size]
        )}
      >
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
          <h2 id={`${testId}-title`} className="text-base font-semibold text-text-primary">{title}</h2>
          {!hideCloseButton && (
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="inline-flex h-11 w-11 items-center justify-center rounded-md text-text-secondary transition-colors duration-150 hover:bg-bg-tertiary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X size={20} />
            </button>
          )}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
        {footer && (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-4 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}

Modal.displayName = 'Modal';

// ============================================================
// Dialog (非模态、无遮罩)
// ============================================================

export interface DialogProps extends BaseComponentProps {
  /** 是否打开 */
  open: boolean;
  /** 关闭回调 */
  onClose: () => void;
  /** 标题 */
  title?: string;
  /** 内容 */
  children: ReactNode;
  /** 尺寸 */
  size?: ModalSize;
  /** 触发元素 */
  trigger?: ReactNode;
  /** 位置 */
  position?: 'top' | 'bottom' | 'left' | 'right';
  /** 对齐 */
  align?: 'start' | 'center' | 'end';
}

export function Dialog({ open, onClose, title, children, size = 'md', trigger, position = 'bottom', align = 'start', testId, className }: DialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement>(null);
  const [mounted, setMounted] = useState(false);

  // 点击外部关闭
  useClickOutside(dialogRef, onClose, { enabled: open });

  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  if (destroyOnClose && !open && !mounted) return null;

  const dialogContent = (
    <div className={cn('relative inline-flex', className)} data-testid={testId}>
      {trigger && (
        <span ref={triggerRef}>
          {trigger}
        </span>
      )}
      {open && createPortal(
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="false"
          aria-labelledby={title ? `${testId}-title` : undefined}
          className={cn(
            'fixed z-[var(--c-z-dropdown)] flex flex-col overflow-hidden rounded-lg border border-border',
            'bg-bg-secondary shadow-overlay',
            SIZE_CLASSES[size],
            position === 'top' && 'bottom-full left-0 mb-2',
            position === 'bottom' && 'top-full left-0 mt-2',
            position === 'left' && 'right-full top-0 mr-2',
            position === 'right' && 'left-full top-0 ml-2',
            align === 'start' && 'items-start',
            align === 'center' && 'items-center',
            align === 'end' && 'items-end',
            'animate-in fade-in zoom-in-95 duration-150'
          )}
          style={{ maxWidth: SIZE_CLASSES[size].replace('max-w-', '') }}
        >
          {title && <header className="flex h-10 shrink-0 items-center justify-between border-b border-border px-3"><h3 id={`${testId}-title`} className="text-sm font-semibold text-text-primary">{title}</h3><button onClick={onClose} aria-label="关闭" className="p-1 text-text-tertiary hover:text-text-primary"><X size={16} /></button></header>}
          <div className="min-h-0 flex-1 overflow-y-auto p-3">{children}</div>
        </div>,
        document.body
      )}
    </div>
  );

  return dialogContent;
}

Dialog.displayName = 'Dialog';

// ============================================================
// Popover
// ============================================================

export interface PopoverProps extends BaseComponentProps {
  /** 触发内容 */
  trigger: ReactNode;
  /** 浮层内容 */
  content: ReactNode;
  /** 触发方式 */
  triggerType?: 'click' | 'hover' | 'focus';
  /** 位置 */
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end' | 'left-start' | 'left-end' | 'right-start' | 'right-end';
  /** 偏移量 */
  offset?: number;
  /** 显示箭头 */
  showArrow?: boolean;
  /** 延迟显示 */
  delayShow?: number;
  /** 延迟隐藏 */
  delayHide?: number;
}

const PLACEMENT_CLASSES: Record<string, string> = {
  top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
  bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
  left: 'right-full top-1/2 -translate-y-1/2 mr-2',
  right: 'left-full top-1/2 -translate-y-1/2 ml-2',
  'top-start': 'bottom-full left-0 mb-2',
  'top-end': 'bottom-full right-0 mb-2',
  'bottom-start': 'top-full left-0 mt-2',
  'bottom-end': 'top-full right-0 mt-2',
  'left-start': 'right-full top-0 mr-2',
  'left-end': 'right-full bottom-0 mr-2',
  'right-start': 'left-full top-0 ml-2',
  'right-end': 'left-full bottom-0 ml-2',
};

export function Popover({ trigger, content, triggerType = 'click', placement = 'bottom', offset = 8, showArrow = true, delayShow = 0, delayHide = 150, testId, className }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const [show, setShow] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement>(null);
  const showTimer = useRef<ReturnType<typeof setTimeout>>();
  const hideTimer = useRef<ReturnType<typeof setTimeout>>();

  const clearTimers = () => {
    if (showTimer.current) clearTimeout(showTimer.current);
    if (hideTimer.current) clearTimeout(hideTimer.current);
  };

  const handleOpen = () => {
    clearTimers();
    showTimer.current = setTimeout(() => {
      setShow(true);
      setTimeout(() => setOpen(true), 10);
    }, delayShow);
  };

  const handleClose = () => {
    clearTimers();
    hideTimer.current = setTimeout(() => {
      setOpen(false);
      setTimeout(() => setShow(false), 150);
    }, delayHide);
  };

  const handleToggle = () => {
    if (open) handleClose(); else handleOpen();
  };

  // 点击外部关闭
  useClickOutside(popoverRef, handleClose, { enabled: open });

  // 键盘 ESC 关闭
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const placementClass = PLACEMENT_CLASSES[placement] || PLACEMENT_CLASSES.bottom;

  return (
    <div className={cn('relative inline-flex', className)} data-testid={testId}>
      <span ref={triggerRef}>
        {React.isValidElement(trigger) 
          ? React.cloneElement(trigger, { 
              onClick: triggerType === 'click' ? handleToggle : undefined,
              onMouseEnter: triggerType === 'hover' ? handleOpen : undefined,
              onMouseLeave: triggerType === 'hover' ? handleClose : undefined,
              onFocus: triggerType === 'focus' ? handleOpen : undefined,
              onBlur: triggerType === 'focus' ? handleClose : undefined,
            })
          : trigger
        }
      </span>
      {show && createPortal(
        <div
          ref={popoverRef}
          role="tooltip"
          className={cn(
            'absolute z-[var(--c-z-dropdown)] flex flex-col overflow-hidden rounded-lg border border-border',
            'bg-bg-secondary shadow-overlay p-3 min-w-[200px] max-w-[320px]',
            placementClass,
            'animate-in fade-in zoom-in-95 duration-150'
          )}
        >
          {showArrow && (
            <div className="absolute w-2 h-2 bg-bg-secondary border-l border-t border-border rotate-45" style={{
              ...(placement.startsWith('top') && { bottom: -4, left: 'calc(50% - 4px)' }),
              ...(placement.startsWith('bottom') && { top: -4, left: 'calc(50% - 4px)' }),
              ...(placement.startsWith('left') && { right: -4, top: 'calc(50% - 4px)' }),
              ...(placement.startsWith('right') && { left: -4, top: 'calc(50% - 4px)' }),
            }} />
          )}
          {content}
        </div>,
        document.body
      )}
    </div>
  );
}

Popover.displayName = 'Popover';

// ============================================================
// Tooltip
// ============================================================

export interface TooltipProps extends BaseComponentProps {
  /** 触发内容 */
  children: ReactNode;
  /** 提示内容 */
  content: ReactNode;
  /** 位置 */
  placement?: 'top' | 'bottom' | 'left' | 'right';
  /** 延迟显示 */
  delayShow?: number;
  /** 延迟隐藏 */
  delayHide?: number;
}

export function Tooltip({ children, content, placement = 'top', delayShow = 200, delayHide = 100, testId, className }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const showTimer = useRef<ReturnType<typeof setTimeout>>();
  const hideTimer = useRef<ReturnType<typeof setTimeout>>();

  const clearTimers = () => {
    if (showTimer.current) clearTimeout(showTimer.current);
    if (hideTimer.current) clearTimeout(hideTimer.current);
  };

  const handleShow = () => {
    clearTimers();
    showTimer.current = setTimeout(() => setOpen(true), delayShow);
  };

  const handleHide = () => {
    clearTimers();
    hideTimer.current = setTimeout(() => setOpen(false), delayHide);
  };

  const child = React.Children.only(children);

  return (
    <span className={cn('relative inline-flex', className)} data-testid={testId}
      onMouseEnter={handleShow}
      onMouseLeave={handleHide}
      onFocus={handleShow}
      onBlur={handleHide}
    >
      {React.cloneElement(child, { 'aria-describedby': open ? `${testId}-tooltip` : undefined })}
      {open && createPortal(
        <div
          ref={tooltipRef}
          id={`${testId}-tooltip`}
          role="tooltip"
          className={cn(
            'absolute z-[var(--c-z-tooltip)] px-2 py-1 text-xs font-medium text-text-on-accent bg-text-primary rounded',
            'shadow-overlay whitespace-nowrap animate-in fade-in zoom-in-95 duration-100',
            placement === 'top' && 'bottom-full left-1/2 -translate-x-1/2 mb-2',
            placement === 'bottom' && 'top-full left-1/2 -translate-x-1/2 mt-2',
            placement === 'left' && 'right-full top-1/2 -translate-y-1/2 mr-2',
            placement === 'right' && 'left-full top-1/2 -translate-y-1/2 ml-2',
          )}
        >
          {content}
        </div>,
        document.body
      )}
    </span>
  );
}

Tooltip.displayName = 'Tooltip';

// ============================================================
// DropdownMenu
// ============================================================

export interface DropdownMenuProps extends BaseComponentProps {
  /** 触发元素 */
  trigger: ReactNode;
  /** 菜单项 */
  items: DropdownMenuItem[];
  /** 触发方式 */
  triggerType?: 'click' | 'hover';
  /** 位置 */
  placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end';
  /** 宽度 */
  minWidth?: string;
}

export function DropdownMenu({ trigger, items, triggerType = 'click', placement = 'bottom-start', minWidth = '160px', testId, className }: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement>(null);

  const handleToggle = () => setOpen(!open);
  const handleClose = () => setOpen(false);

  // 点击外部关闭
  useClickOutside(menuRef, handleClose, { enabled: open });

  // 键盘导航
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { handleClose(); triggerRef.current?.focus(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const items = menuRef.current?.querySelectorAll('[role="menuitem"]:not([disabled])');
        if (!items?.length) return;
        const currentIndex = Array.from(items).findIndex(el => el === document.activeElement);
        const nextIndex = e.key === 'ArrowDown' ? (currentIndex + 1) % items.length : (currentIndex - 1 + items.length) % items.length;
        (items[nextIndex] as HTMLElement)?.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  return (
    <div className={cn('relative inline-flex', className)} data-testid={testId}>
      <span ref={triggerRef}>
        {React.isValidElement(trigger)
          ? React.cloneElement(trigger, { onClick: triggerType === 'click' ? handleToggle : undefined, onMouseEnter: triggerType === 'hover' ? handleToggle : undefined })
          : trigger
        }
      </span>
      {open && createPortal(
        <div
          ref={menuRef}
          role="menu"
          className={cn(
            'absolute z-[var(--c-z-dropdown)] min-w-[160px] rounded-lg border border-border bg-bg-secondary shadow-overlay py-1',
            'animate-in fade-in zoom-in-95 duration-150',
            placement === 'bottom-start' && 'top-full left-0 mt-1',
            placement === 'bottom-end' && 'top-full right-0 mt-1',
            placement === 'top-start' && 'bottom-full left-0 mb-1',
            placement === 'top-end' && 'bottom-full right-0 mb-1',
          )}
          style={{ minWidth }}
        >
          {items.map((item, index) => {
            if (item.divider) return <hr key={index} className="my-1 border-border" role="separator" />;
            return (
              <button
                key={item.key}
                role="menuitem"
                disabled={item.disabled}
                onClick={() => { if (!item.disabled) { item.onClick?.(); handleClose(); } }}
                className={cn(
                  'w-full px-3 py-2 text-sm text-left flex items-center gap-2 transition-colors duration-100',
                  'focus-visible:outline-none focus-visible:bg-accent-subtle focus-visible:text-accent',
                  item.disabled && 'opacity-40 pointer-events-none cursor-not-allowed',
                  item.danger && 'text-danger focus-visible:text-danger',
                  'hover:bg-bg-tertiary'
                )}
                tabIndex={0}
              >
                {item.icon && <span className="shrink-0">{item.icon}</span>}
                <span className="flex-1 truncate">{item.label}</span>
                {item.shortcut && <span className="text-text-tertiary text-[11px] font-mono">{item.shortcut}</span>}
                {item.checked && <Check size={14} className="shrink-0 text-accent" />}
              </button>
            );
          })}
        </div>,
        document.body
      )}
    </div>
  );
}

DropdownMenu.displayName = 'DropdownMenu';

// ============================================================
// ActionSheet (移动端底部弹层)
// ============================================================

export interface ActionSheetProps extends BaseComponentProps {
  /** 是否打开 */
  open: boolean;
  /** 关闭回调 */
  onClose: () => void;
  /** 标题 */
  title?: string;
  /** 描述 */
  description?: string;
  /** 动作项 */
  actions: Array<{ key: string; label: string; icon?: ReactNode; danger?: boolean; disabled?: boolean; onClick: () => void }>;
  /** 取消按钮文案 */
  cancelText?: string;
  /** 圆角 */
  rounded?: boolean;
}

export function ActionSheet({ open, onClose, title, description, actions, cancelText = '取消', rounded = true, testId, className }: ActionSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);

  useFocusTrap(sheetRef, { enabled: open });

  useEffect(() => {
    if (open) setMounted(true);
    const handleKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  // 防止 body 滚动
  useEffect(() => {
    if (open) { document.body.style.overflow = 'hidden'; }
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  if (!mounted && !open) return null;

  return createPortal(
    <div className={cn('fixed inset-0 z-[var(--c-z-drawer)] flex flex-col', className)} data-testid={testId}>
      <div className="absolute inset-0 bg-black/50 transition-opacity duration-200" onClick={onClose} aria-hidden="true" />
      <div
        ref={sheetRef}
        className={cn(
          'relative flex flex-col w-full max-h-[85vh] bg-bg-secondary',
          rounded ? 'rounded-t-lg' : 'rounded-none',
          'shadow-drag animate-in slide-in-from-bottom-full duration-200 ease-standard',
          'md:hidden'
        )}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? `${testId}-title` : undefined}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div>
            {title && <h3 id={`${testId}-title`} className="text-base font-semibold text-text-primary">{title}</h3>}
            {description && <p className="text-sm text-text-secondary mt-0.5">{description}</p>}
          </div>
          <button onClick={onClose} aria-label="关闭" className="p-1 text-text-tertiary hover:text-text-primary"><X size={20} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
          {actions.map((action, index) => (
            <button
              key={action.key}
              type="button"
              onClick={() => { action.onClick(); onClose(); }}
              disabled={action.disabled}
              className={cn(
                'w-full flex items-center justify-center gap-2 px-4 py-3 rounded-lg text-base font-medium transition-colors duration-150',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                action.danger ? 'text-danger hover:bg-danger-subtle' : 'text-text-primary hover:bg-bg-tertiary',
                action.disabled && 'opacity-40 cursor-not-allowed'
              )}
            >
              {action.icon && <span className="shrink-0">{action.icon}</span>}
              {action.label}
            </button>
          ))}
        </div>
        <div className="border-t border-border px-4 py-3 safe-bottom">
          <button
            type="button"
            onClick={onClose}
            className={cn(
              'w-full flex items-center justify-center px-4 py-3 rounded-lg text-base font-medium transition-colors duration-150',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
              'text-text-primary hover:bg-bg-tertiary'
            )}
          >
            {cancelText}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

ActionSheet.displayName = 'ActionSheet';

export type { ModalProps, DialogProps, PopoverProps, TooltipProps, DropdownMenuProps, ActionSheetProps };