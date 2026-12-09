// Tabs / Breadcrumb / Pagination / MobileTabBar - 导航组件
// 设计原则：零裸色值、Design Tokens 优先、完整无障碍、键盘导航支持

import { forwardRef, useState, useRef, useEffect, type HTMLAttributes } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps, ComponentSize, TabItem, BreadcrumbItem, DropdownMenuItem } from '../types';
import { ChevronRight, ChevronLeft, MoreHorizontal, Home, Menu, X } from 'lucide-react';

// ============================================================
// Tabs
// ============================================================

export interface TabsProps extends BaseComponentProps {
  /** 标签项 */
  items: TabItem[];
  /** 当前激活标签 */
  activeKey?: string;
  /** 默认激活标签 */
  defaultActiveKey?: string;
  /** 变化回调 */
  onChange?: (key: string) => void;
  /** 变体 */
  variant?: 'line' | 'card' | 'capsule';
  /** 尺寸 */
  size?: ComponentSize;
  /** 可滚动 */
  scrollable?: boolean;
  /** 标签位置 */
  tabPosition?: 'top' | 'bottom' | 'left' | 'right';
}

const SIZE_CLASSES: Record<ComponentSize, string> = {
  xs: 'px-2 py-1 text-[11px]',
  sm: 'px-3 py-1.5 text-xs',
  md: 'px-4 py-2 text-sm',
  lg: 'px-6 py-2.5 text-base',
  xl: 'px-8 py-3 text-lg',
};

const VARIANT_CLASSES: Record<string, { tab: string; active: string; indicator: string }> = {
  line: {
    tab: 'border-b-2 border-transparent',
    active: 'border-accent text-accent',
    indicator: 'absolute bottom-0 left-0 h-0.5 bg-accent transition-all duration-200 ease-standard',
  },
  card: {
    tab: 'rounded-md border border-transparent',
    active: 'bg-accent-subtle text-accent border-accent/30',
    indicator: '',
  },
  capsule: {
    tab: 'rounded-full',
    active: 'bg-accent text-text-on-accent shadow-sm',
    indicator: '',
  },
};

export function Tabs({ items, activeKey, defaultActiveKey, onChange, variant = 'line', size = 'md', scrollable = false, tabPosition = 'top', testId, className }: TabsProps) {
  const isControlled = activeKey !== undefined;
  const [uncontrolledActiveKey, setUncontrolledActiveKey] = useState(defaultActiveKey || items[0]?.key || '');
  const currentActiveKey = isControlled ? activeKey : uncontrolledActiveKey;
  const variantConfig = VARIANT_CLASSES[variant];
  const tabsRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLDivElement>(null);

  // 滚动到激活标签
  const scrollToActive = () => {
    if (!scrollable || !tabsRef.current) return;
    const activeTab = tabsRef.current.querySelector(`[data-tab-key="${currentActiveKey}"]`);
    if (activeTab) {
      activeTab.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  };

  useEffect(() => {
    scrollToActive();
  }, [currentActiveKey]);

  const handleTabClick = (key: string) => {
    if (!isControlled) setUncontrolledActiveKey(key);
    onChange?.(key);
  };

  const isVertical = tabPosition === 'left' || tabPosition === 'right';
  const containerClasses = cn('flex', isVertical ? 'flex-col' : 'flex-row', className);

  return (
    <div className={containerClasses} data-testid={testId}>
      <div
        ref={tabsRef}
        role="tablist"
        aria-orientation={isVertical ? 'vertical' : 'horizontal'}
        className={cn(
          'flex',
          isVertical ? 'flex-col gap-1' : 'flex-row gap-1',
          scrollable && 'overflow-x-auto scrollbar-hide pb-1',
          variant === 'line' && !isVertical && 'border-b border-border'
        )}
      >
        {items.map((item, index) => {
          const isActive = item.key === currentActiveKey;
          const disabled = item.disabled;
          
          return (
            <button
              key={item.key}
              role="tab"
              aria-selected={isActive}
              aria-controls={`${testId}-panel-${item.key}`}
              id={`${testId}-tab-${item.key}`}
              data-tab-key={item.key}
              disabled={disabled}
              onClick={() => !disabled && handleTabClick(item.key)}
              className={cn(
                'relative flex items-center gap-1.5 font-medium whitespace-nowrap transition-all duration-150 ease-standard',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2',
                SIZE_CLASSES[size],
                variantConfig.tab,
                isActive && variantConfig.active,
                disabled && 'opacity-40 cursor-not-allowed',
                !isVertical && 'hover:text-text-primary',
                isVertical && 'justify-start'
              )}
              tabIndex={isActive ? 0 : -1}
            >
              {item.icon && <span className="shrink-0">{item.icon}</span>}
              {item.label}
              {item.badge && (
                <span className={cn('px-1.5 py-0.5 rounded-full text-[10px] font-medium', isActive ? 'bg-accent text-text-on-accent' : 'bg-bg-tertiary text-text-secondary')}>
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
        {variant === 'line' && !isVertical && (
          <div
            ref={indicatorRef}
            role="presentation"
            className={cn(variantConfig.indicator)}
            style={{ width: 0 }} // 简化实现，实际应计算宽度位置
          />
        )}
      </div>
      <div className={cn(isVertical ? 'flex-1' : 'w-full')}>
        {items.map((item) => {
          const isActive = item.key === currentActiveKey;
          return (
            <div
              key={item.key}
              role="tabpanel"
              id={`${testId}-panel-${item.key}`}
              aria-labelledby={`${testId}-tab-${item.key}`}
              hidden={!isActive}
              className={cn('animate-in fade-in duration-150')}
            >
              {item.content}
            </div>
          );
        })}
      </div>
    </div>
  );
}

Tabs.displayName = 'Tabs';

// ============================================================
// Breadcrumb
// ============================================================

export interface BreadcrumbProps extends BaseComponentProps {
  /** 面包屑项 */
  items: BreadcrumbItem[];
  /** 分隔符 */
  separator?: React.ReactNode;
  /** 最大显示项数 */
  maxItems?: number;
  /** 溢出处理 */
  onOverflow?: (hiddenItems: BreadcrumbItem[]) => void;
}

export function Breadcrumb({ items, separator, maxItems = 5, testId, className }: BreadcrumbProps) {
  const SeparatorIcon = separator || <ChevronRight size={12} className="text-text-tertiary" />;
  const [expanded, setExpanded] = useState(false);
  const showItems = expanded || items.length <= maxItems ? items : items.slice(0, maxItems - 1);
  const hiddenItems = expanded ? [] : items.slice(maxItems - 1);
  const hasOverflow = items.length > maxItems;

  return (
    <nav className={cn('flex items-center gap-1 text-sm', className)} aria-label="面包屑导航" data-testid={testId}>
      <ol className="flex items-center gap-1 flex-wrap">
        {showItems.map((item, index) => {
          const isLast = index === showItems.length - 1;
          const isFirst = index === 0;
          
          return (
            <li key={item.key} className="flex items-center gap-1">
              {(!isFirst || hasOverflow) && <span className="text-text-tertiary" aria-hidden="true">{SeparatorIcon}</span>}
              {item.href ? (
                <a
                  href={item.href}
                  className={cn('text-text-secondary hover:text-text-primary transition-colors', isLast && 'font-medium text-text-primary')}
                  aria-current={isLast ? 'page' : undefined}
                >
                  {item.label}
                </a>
              ) : (
                <span className={cn(isLast ? 'font-medium text-text-primary' : 'text-text-secondary')}>
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
        {hasOverflow && !expanded && (
          <li className="flex items-center gap-1">
            <span className="text-text-tertiary" aria-hidden="true">{SeparatorIcon}</span>
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="text-text-tertiary hover:text-text-primary transition-colors p-0.5"
              aria-label={`展开 ${hiddenItems.length} 个隐藏项目`}
            >
              <MoreHorizontal size={12} />
            </button>
          </li>
        )}
        {hasOverflow && expanded && (
          <>
            <li className="flex items-center gap-1">
              <span className="text-text-tertiary" aria-hidden="true">{SeparatorIcon}</span>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="text-text-tertiary hover:text-text-primary transition-colors p-0.5"
                aria-label="收起"
              >
                <ChevronLeft size={12} />
              </button>
            </li>
            {hiddenItems.map((item, index) => (
              <li key={item.key} className="flex items-center gap-1">
                <span className="text-text-tertiary" aria-hidden="true">{SeparatorIcon}</span>
                {item.href ? (
                  <a href={item.href} className="text-text-secondary hover:text-text-primary transition-colors">{item.label}</a>
                ) : (
                  <span className="text-text-secondary">{item.label}</span>
                )}
              </li>
            ))}
          </>
        )}
      </ol>
    </nav>
  );
}

Breadcrumb.displayName = 'Breadcrumb';

// ============================================================
// Pagination
// ============================================================

export interface PaginationProps extends BaseComponentProps {
  /** 当前页 */
  current: number;
  /** 总数 */
  total: number;
  /** 每页大小 */
  pageSize?: number;
  /** 页码变化 */
  onChange?: (page: number, pageSize: number) => void;
  /** 页码大小变化 */
  onPageSizeChange?: (pageSize: number) => void;
  /** 显示总数 */
  showTotal?: boolean;
  /** 显示跳转 */
  showQuickJumper?: boolean;
  /** 显示页码大小选择 */
  showSizeChanger?: boolean;
  /** 页码大小选项 */
  pageSizeOptions?: number[];
  /** 简化模式 */
  simple?: boolean;
}

const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

export function Pagination({ current, total, pageSize = 10, onChange, onPageSizeChange, showTotal = true, showQuickJumper = false, showSizeChanger = false, pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS, simple = false, testId, className }: PaginationProps) {
  const totalPages = Math.ceil(total / pageSize);
  const [inputValue, setInputValue] = useState(String(current));
  const [showSizeOptions, setShowSizeOptions] = useState(false);

  const handlePageChange = (page: number) => {
    const clampedPage = Math.max(1, Math.min(totalPages, page));
    if (clampedPage !== current) {
      onChange?.(clampedPage, pageSize);
      setInputValue(String(clampedPage));
    }
  };

  const handleSizeChange = (size: number) => {
    const newPage = Math.ceil((current * pageSize) / size);
    onPageSizeChange?.(size);
    onChange?.(Math.max(1, newPage), size);
    setShowSizeOptions(false);
  };

  if (simple) {
    return (
      <div className={cn('flex items-center gap-2', className)} data-testid={testId}>
        <button
          type="button"
          onClick={() => handlePageChange(current - 1)}
          disabled={current <= 1}
          className="px-2 py-1 text-sm border border-border rounded hover:bg-bg-tertiary disabled:opacity-40"
          aria-label="上一页"
        >
          <ChevronLeft size={14} />
        </button>
        <span className="text-sm text-text-secondary">
          {current} / {totalPages}
        </span>
        <button
          type="button"
          onClick={() => handlePageChange(current + 1)}
          disabled={current >= totalPages}
          className="px-2 py-1 text-sm border border-border rounded hover:bg-bg-tertiary disabled:opacity-40"
          aria-label="下一页"
        >
          <ChevronRight size={14} />
        </button>
      </div>
    );
  }

  const pages: (number | 'ellipsis')[] = [];
  const maxVisiblePages = 5;
  
  if (totalPages <= maxVisiblePages + 2) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    if (current > 3) pages.push('ellipsis');
    const start = Math.max(2, current - 1);
    const end = Math.min(totalPages - 1, current + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (current < totalPages - 2) pages.push('ellipsis');
    pages.push(totalPages);
  }

  return (
    <div className={cn('flex items-center gap-2 flex-wrap', className)} data-testid={testId} role="navigation" aria-label="分页">
      {showTotal && (
        <span className="text-sm text-text-tertiary">
          共 {total} 条
        </span>
      )}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => handlePageChange(current - 1)}
          disabled={current <= 1}
          className="px-2 py-1 text-sm border border-border rounded hover:bg-bg-tertiary disabled:opacity-40 transition-colors"
          aria-label="上一页"
        >
          <ChevronLeft size={14} />
        </button>
        {pages.map((page, index) => (
          <React.Fragment key={index}>
            {page === 'ellipsis' ? (
              <span className="px-2 py-1 text-sm text-text-tertiary">…</span>
            ) : (
              <button
                type="button"
                onClick={() => handlePageChange(page)}
                className={cn(
                  'px-3 py-1 text-sm rounded transition-colors',
                  page === current ? 'bg-accent text-text-on-accent' : 'border border-border hover:bg-bg-tertiary'
                )}
                aria-label={`第 ${page} 页`}
                aria-current={page === current ? 'page' : undefined}
              >
                {page}
              </button>
            )}
          </React.Fragment>
        ))}
        <button
          type="button"
          onClick={() => handlePageChange(current + 1)}
          disabled={current >= totalPages}
          className="px-2 py-1 text-sm border border-border rounded hover:bg-bg-tertiary disabled:opacity-40 transition-colors"
          aria-label="下一页"
        >
          <ChevronRight size={14} />
        </button>
      </div>
      {showQuickJumper && totalPages > 1 && (
        <div className="flex items-center gap-1 text-sm text-text-secondary">
          <span>跳转至</span>
          <input
            type="number"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onBlur={() => handlePageChange(parseInt(inputValue) || 1)}
            onKeyDown={(e) => e.key === 'Enter' && handlePageChange(parseInt(inputValue) || 1)}
            min={1}
            max={totalPages}
            className="w-16 px-2 py-1 text-sm border border-border rounded text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            aria-label="页码输入"
          />
          <span>页</span>
        </div>
      )}
      {showSizeChanger && (
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowSizeOptions(!showSizeOptions)}
            className="flex items-center gap-1 px-2 py-1 text-sm border border-border rounded hover:bg-bg-tertiary transition-colors"
            aria-haspopup="listbox"
            aria-expanded={showSizeOptions}
          >
            <span>{pageSize} 条/页</span>
            <ChevronDown size={12} />
          </button>
          {showSizeOptions && (
            <div className="absolute right-0 top-full mt-1 z-[var(--c-z-dropdown)] bg-bg-secondary border border-border rounded shadow-overlay min-w-[120px]">
              {pageSizeOptions.map(size => (
                <button
                  key={size}
                  type="button"
                  onClick={() => handleSizeChange(size)}
                  className={cn('w-full px-3 py-2 text-sm text-left hover:bg-bg-tertiary', size === pageSize && 'text-accent font-medium')}
                  role="option"
                  aria-selected={size === pageSize}
                >
                  {size} 条/页
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

Pagination.displayName = 'Pagination';

// ============================================================
// MobileTabBar
// ============================================================

export interface MobileTabBarProps extends BaseComponentProps {
  /** 标签项 */
  items: Array<{ key: string; label: string; icon: React.ReactNode; badge?: string | number; dot?: boolean }>;
  /** 当前激活标签 */
  activeKey?: string;
  /** 默认激活标签 */
  defaultActiveKey?: string;
  /** 变化回调 */
  onChange?: (key: string) => void;
  /** 安全区域底部间距 */
  safeArea?: boolean;
}

export function MobileTabBar({ items, activeKey, defaultActiveKey, onChange, safeArea = true, testId, className }: MobileTabBarProps) {
  const isControlled = activeKey !== undefined;
  const [uncontrolledActiveKey, setUncontrolledActiveKey] = useState(defaultActiveKey || items[0]?.key || '');
  const currentActiveKey = isControlled ? activeKey : uncontrolledActiveKey;

  const handleTabClick = (key: string) => {
    if (!isControlled) setUncontrolledActiveKey(key);
    onChange?.(key);
  };

  return (
    <div
      className={cn(
        'fixed bottom-0 left-0 right-0 z-[var(--c-z-sticky)] bg-bg-secondary border-t border-border',
        safeArea && 'pb-safe',
        className
      )}
      role="tablist"
      aria-label="主导航"
      data-testid={testId}
    >
      <div className="grid grid-cols-3 max-w-[768px] mx-auto">
        {items.map((item) => {
          const isActive = item.key === currentActiveKey;
          return (
            <button
              key={item.key}
              role="tab"
              aria-selected={isActive}
              aria-label={item.label}
              onClick={() => handleTabClick(item.key)}
              className={cn(
                'relative flex flex-col items-center justify-center gap-1 py-3 px-2',
                'transition-colors duration-150',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset',
                isActive ? 'text-accent' : 'text-text-tertiary'
              )}
            >
              <div className="relative flex items-center justify-center" style={{ width: 24, height: 24 }}>
                {item.icon}
                {(item.badge || item.dot) && (
                  <span className={cn(
                    'absolute -top-1 -right-1 min-w-[16px] h-4 rounded-full bg-danger text-[10px] font-medium text-text-on-accent flex items-center justify-center px-1',
                    item.dot && 'w-1.5 h-1.5 min-w-0 p-0'
                  )}>
                    {item.dot ? null : item.badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-medium truncate w-max">{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

MobileTabBar.displayName = 'MobileTabBar';

export type { TabsProps, BreadcrumbProps, PaginationProps, MobileTabBarProps };