// Badge / Avatar / CodeBlock / MarkdownContent / Table / KeyValue / Collapse - 数据展示组件
// 设计原则：零裸色值、Design Tokens 优先、完整无障碍

import { forwardRef, type HTMLAttributes } from 'react';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps, ComponentTone, ComponentSize, ComponentVariant } from '../types';
import { Copy, Check, Download, ChevronDown, ChevronRight } from 'lucide-react';
import { Prism } from 'prismjs';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-javascript';
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-json';
import 'prismjs/components/prism-css';
import 'prismjs/components/prism-bash';
import 'prismjs/components/prism-markdown';

// ============================================================
// Badge
// ============================================================

export type BadgeTone = ComponentTone | 'default';
export type BadgeSize = ComponentSize;
export type BadgeVariant = ComponentVariant;

const TONE_VARIANT_CLASSES: Record<BadgeTone, Record<BadgeVariant, string>> = {
  default: {
    primary: 'bg-text-primary text-bg-primary',
    secondary: 'bg-bg-tertiary text-text-primary border border-border',
    ghost: 'bg-transparent text-text-secondary',
    danger: 'bg-danger-subtle text-danger border border-danger',
    soft: 'bg-bg-tertiary text-text-secondary',
    outline: 'border border-border text-text-secondary',
  },
  success: {
    primary: 'bg-success text-text-on-accent',
    secondary: 'bg-success-subtle text-success border border-success',
    ghost: 'bg-transparent text-success',
    danger: 'bg-success text-text-on-accent',
    soft: 'bg-success-subtle text-success',
    outline: 'border border-success text-success',
  },
  warning: {
    primary: 'bg-warning text-text-on-accent',
    secondary: 'bg-warning-subtle text-warning border border-warning',
    ghost: 'bg-transparent text-warning',
    danger: 'bg-warning text-text-on-accent',
    soft: 'bg-warning-subtle text-warning',
    outline: 'border border-warning text-warning',
  },
  danger: {
    primary: 'bg-danger text-text-on-accent',
    secondary: 'bg-danger-subtle text-danger border border-danger',
    ghost: 'bg-transparent text-danger',
    danger: 'bg-danger text-text-on-accent',
    soft: 'bg-danger-subtle text-danger',
    outline: 'border border-danger text-danger',
  },
  accent: {
    primary: 'bg-accent text-text-on-accent',
    secondary: 'bg-accent-subtle text-accent border border-accent',
    ghost: 'bg-transparent text-accent',
    danger: 'bg-accent text-text-on-accent',
    soft: 'bg-accent-subtle text-accent',
    outline: 'border border-accent text-accent',
  },
  muted: {
    primary: 'bg-text-tertiary text-bg-primary',
    secondary: 'bg-bg-inset text-text-tertiary border border-border-subtle',
    ghost: 'bg-transparent text-text-tertiary',
    danger: 'bg-text-tertiary text-bg-primary',
    soft: 'bg-bg-inset text-text-tertiary',
    outline: 'border border-border-subtle text-text-tertiary',
  },
};

const SIZE_CLASSES: Record<BadgeSize, string> = {
  xs: 'px-1.5 py-0.5 text-[10px] gap-0.5',
  sm: 'px-2 py-0.5 text-xs gap-1',
  md: 'px-2.5 py-0.5 text-xs gap-1',
  lg: 'px-3 py-1 text-sm gap-1.5',
  xl: 'px-4 py-1.5 text-base gap-2',
};

export interface BadgeProps extends BaseComponentProps {
  children: React.ReactNode;
  tone?: BadgeTone;
  size?: BadgeSize;
  variant?: BadgeVariant;
  icon?: React.ReactNode;
  dot?: boolean;
  removable?: boolean;
  onRemove?: () => void;
}

export function Badge({ children, tone = 'default', size = 'md', variant = 'soft', icon, dot, removable, onRemove, testId, className }: BadgeProps) {
  const toneKey = tone === 'default' ? 'muted' : tone;
  const variantClasses = TONE_VARIANT_CLASSES[toneKey]?.[variant] || TONE_VARIANT_CLASSES.muted[variant];

  return (
    <span
      className={cn(
        'inline-flex items-center font-medium rounded-full',
        SIZE_CLASSES[size],
        variantClasses,
        className
      )}
      data-testid={testId}
    >
      {dot && <span className={cn('w-1.5 h-1.5 rounded-full', toneKey === 'muted' ? 'bg-text-tertiary' : 'bg-current')} />}
      {icon && <span className="shrink-0">{icon}</span>}
      {children}
      {removable && (
        <button
          type="button"
          onClick={onRemove}
          className={cn('ml-1 p-0.5 rounded-full hover:bg-black/10 hover:bg-white/10 transition-colors', size === 'xs' && 'text-[10px]', size === 'sm' && 'text-xs')}
          aria-label="移除"
        >
          <X size={size === 'xs' ? 8 : size === 'sm' ? 10 : 12} />
        </button>
      )}
    </span>
  );
}

Badge.displayName = 'Badge';

// 兼容旧 StatusBadge API
export type StatusBadgeTone = 'success' | 'muted' | 'danger' | 'accent';
export function StatusBadge({ tone, children, className = '', testId }: { tone: StatusBadgeTone; children: React.ReactNode; className?: string; testId?: string }) {
  return <Badge tone={tone} variant="soft" size="md" className={className} testId={testId}>{children}</Badge>;
}

// ============================================================
// Avatar
// ============================================================

export interface AvatarProps extends BaseComponentProps {
  /** 图片源 */
  src?: string;
  /** 备用文本（首字母） */
  alt?: string;
  /** 尺寸 */
  size?: ComponentSize | number;
  /** 形状 */
  shape?: 'circle' | 'square';
  /** 状态指示器 */
  status?: 'online' | 'offline' | 'busy' | 'away';
  /** 状态位置 */
  statusPosition?: 'bottom-right' | 'top-right' | 'bottom-left' | 'top-left';
}

const AVATAR_SIZE_MAP: Record<ComponentSize, string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-16 h-16 text-lg',
};

const STATUS_SIZE_MAP: Record<ComponentSize, string> = {
  xs: 'w-1.5 h-1.5',
  sm: 'w-2 h-2',
  md: 'w-2.5 h-2.5',
  lg: 'w-3 h-3',
  xl: 'w-4 h-4',
};

const STATUS_COLOR_MAP: Record<string, string> = {
  online: 'bg-success',
  offline: 'bg-text-tertiary',
  busy: 'bg-danger',
  away: 'bg-warning',
};

export function Avatar({ src, alt, size = 'md', shape = 'circle', status, statusPosition = 'bottom-right', testId, className }: AvatarProps) {
  const sizeClass = typeof size === 'number' ? `w-[${size}px] h-[${size}px]` : AVATAR_SIZE_MAP[size];
  const statusSizeClass = typeof size === 'number' ? `w-[${size * 0.25}px] h-[${size * 0.25}px]` : STATUS_SIZE_MAP[size];
  
  const statusPositionClasses: Record<string, string> = {
    'bottom-right': 'bottom-0 right-0',
    'top-right': 'top-0 right-0',
    'bottom-left': 'bottom-0 left-0',
    'top-left': 'top-0 left-0',
  };

  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(n => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  return (
    <div className={cn('relative inline-flex shrink-0', className)} data-testid={testId}>
      {src ? (
        <img
          src={src}
          alt={alt || ''}
          className={cn(
            sizeClass,
            'object-cover',
            shape === 'circle' ? 'rounded-full' : 'rounded-md'
          )}
        />
      ) : (
        <div
          className={cn(
            sizeClass,
            'flex items-center justify-center font-medium bg-accent-subtle text-accent',
            shape === 'circle' ? 'rounded-full' : 'rounded-md',
            'select-none'
          )}
          aria-label={alt}
        >
          {alt ? getInitials(alt) : '?'}
        </div>
      )}
      {status && (
        <span
          className={cn(
            'absolute rounded-full border-2 border-bg-primary',
            statusSizeClass,
            STATUS_COLOR_MAP[status],
            statusPositionClasses[statusPosition]
          )}
          aria-label={`状态: ${status}`}
        />
      )}
    </div>
  );
}

Avatar.displayName = 'Avatar';

// ============================================================
// CodeBlock
// ============================================================

export interface CodeBlockProps extends BaseComponentProps {
  /** 代码内容 */
  code: string;
  /** 语言 */
  language?: string;
  /** 显示行号 */
  lineNumbers?: boolean;
  /** 起始行号 */
  startLine?: number;
  /** 高亮行 */
  highlightLines?: number[];
  /** 可复制 */
  copyable?: boolean;
  /** 最大高度 */
  maxHeight?: string;
  /** 显示语言标签 */
  showLanguage?: boolean;
  /** 主题 */
  theme?: 'dark' | 'light';
  /** 复制回调 */
  onCopy?: (code: string) => void;
}

export function CodeBlock({ code, language = 'text', lineNumbers = true, startLine = 1, highlightLines = [], copyable = true, maxHeight, showLanguage = true, theme = 'dark', onCopy, testId, className }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const codeRef = useRef<HTMLPreElement>(null);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      onCopy?.(code);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('复制失败:', err);
    }
  };

  // 使用 Prism 高亮
  const highlightedCode = language !== 'text' && language !== 'plaintext'
    ? Prism.highlight(code, Prism.languages[language] || Prism.languages.plaintext, language)
    : code;

  const lines = highlightedCode.split('\n');
  const maxLineWidth = String(startLine + lines.length - 1).length;

  return (
    <div className={cn('rounded-lg border border-border bg-bg-primary overflow-hidden', className)} data-testid={testId} style={{ maxHeight }}>
      {(showLanguage || copyable) && (
        <div className="flex items-center justify-between px-3 py-2 border-b border-border bg-bg-tertiary/50">
          {showLanguage && (
            <span className="text-xs font-mono text-text-tertiary uppercase">{language}</span>
          )}
          {copyable && (
            <button
              type="button"
              onClick={handleCopy}
              className={cn(
                'flex items-center gap-1.5 px-2 py-1 rounded text-xs font-medium transition-colors duration-150',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                copied ? 'bg-success text-text-on-accent' : 'bg-bg-secondary text-text-secondary hover:bg-bg-tertiary'
              )}
              aria-label={copied ? '已复制' : '复制代码'}
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              <span>{copied ? '已复制' : '复制'}</span>
            </button>
          )}
        </div>
      )}
      <pre className={cn('p-3 font-mono text-code overflow-x-auto', lineNumbers && 'pl-0')} ref={codeRef}>
        <code className={cn(`language-${language}`, 'text-text-primary')}>
          {lineNumbers ? (
            <>
              {lines.map((line, index) => (
                <div
                  key={index}
                  className={cn(
                    'flex',
                    highlightLines.includes(startLine + index) && 'bg-accent-subtle/30',
                    'min-h-[1.5rem]'
                  )}
                  style={{ '--line-number': `"${startLine + index}"` }}
                >
                  <span
                    className={cn(
                      'select-none pr-3 text-text-tertiary',
                      'w-[2.5rem]',
                      'text-right',
                      'border-r border-border-subtle',
                      'flex-shrink-0'
                    )}
                    aria-hidden="true"
                  >
                    {startLine + index}
                  </span>
                  <span className="pl-3 whitespace-pre">{line}</span>
                </div>
              ))}
            </>
          ) : (
            highlightedCode
          )}
        </code>
      </pre>
    </div>
  );
}

CodeBlock.displayName = 'CodeBlock';

// ============================================================
// MarkdownContent
// ============================================================

export interface MarkdownContentProps extends BaseComponentProps {
  /** Markdown 内容 */
  content: string;
  /** 允许 HTML */
  allowHtml?: boolean;
  /** 代码块配置 */
  codeBlockProps?: Partial<CodeBlockProps>;
  /** 类名前缀 */
  classPrefix?: string;
}

export function MarkdownContent({ content, allowHtml = false, codeBlockProps = {}, classPrefix = 'markdown', testId, className }: MarkdownContentProps) {
  // 简单的 Markdown 渲染（实际项目中建议使用 react-markdown + rehype-highlight）
  // 这里提供基础结构，实际渲染由上层决定
  const [html, setHtml] = useState('');

  useEffect(() => {
    // 简单转换，实际应用中使用成熟库
    let result = content
      .replace(/^### (.*$)/gim, '<h3>$1</h3>')
      .replace(/^## (.*$)/gim, '<h2>$1</h2>')
      .replace(/^# (.*$)/gim, '<h1>$1</h1>')
      .replace(/\*\*(.*)\*\*/gim, '<strong>$1</strong>')
      .replace(/\*(.*)\*/gim, '<em>$1</em>')
      .replace(/`([^`]+)`/gim, '<code>$1</code>')
      .replace(/```(\w+)?\n([\s\S]*?)```/gim, (_match, lang, code) => 
        `<pre class="${classPrefix}-code"><code class="language-${lang || 'text'}">${code.trim()}</code></pre>`
      )
      .replace(/^\- (.*$)/gim, '<li>$1</li>')
      .replace(/^\d+\. (.*$)/gim, '<li>$1</li>')
      .replace(/\n\n/gim, '</p><p>')
      .replace(/\n/gim, '<br>');
    
    result = `<p>${result}</p>`;
    result = result.replace(/<p><\/p>/g, '');
    setHtml(result);
  }, [content]);

  return (
    <div className={cn(`${classPrefix}-body`, className)} data-testid={testId} dangerouslySetInnerHTML={{ __html: html }} />
  );
}

MarkdownContent.displayName = 'MarkdownContent';

// ============================================================
// Table
// ============================================================

export interface ColumnDef<T = Record<string, unknown>> {
  /** 列键 */
  key: string;
  /** 列标题 */
  header: string;
  /** 宽度 */
  width?: string;
  /** 对齐 */
  align?: 'left' | 'center' | 'right';
  /** 渲染函数 */
  render?: (value: unknown, row: T, index: number) => React.ReactNode;
  /** 排序 */
  sortable?: boolean;
  /** 固定列 */
  fixed?: 'left' | 'right';
}

export interface TableProps<T = Record<string, unknown>> extends BaseComponentProps {
  /** 列定义 */
  columns: ColumnDef<T>[];
  /** 数据 */
  data: T[];
  /** 行键 */
  rowKey: keyof T | ((row: T) => string);
  /** 可选中 */
  selectable?: boolean;
  /** 选中行 */
  selectedKeys?: string[];
  /** 选择变化 */
  onSelectionChange?: (keys: string[]) => void;
  /** 加载中 */
  loading?: boolean;
  /** 空状态 */
  emptyText?: string;
  /** 条纹 */
  striped?: boolean;
  /** 边框 */
  bordered?: boolean;
  /** 紧凑 */
  compact?: boolean;
  /** 分页 */
  pagination?: { page: number; pageSize: number; total: number; onChange: (page: number, pageSize: number) => void };
}

export function Table<T extends Record<string, unknown>>({
  columns,
  data,
  rowKey,
  selectable = false,
  selectedKeys = [],
  onSelectionChange,
  loading = false,
  emptyText = '暂无数据',
  striped = true,
  bordered = true,
  compact = false,
  pagination,
  testId,
  className,
}: TableProps<T>) {
  const [sortedData, setSortedData] = useState(data);
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);

  const getRowKey = (row: T) => typeof rowKey === 'function' ? rowKey(row) : String(row[rowKey]);
  const isSelected = (row: T) => selectedKeys.includes(getRowKey(row));
  const allSelected = data.length > 0 && data.every(row => isSelected(row));
  const someSelected = data.some(row => isSelected(row));

  const handleSort = (key: string) => {
    const column = columns.find(c => c.key === key);
    if (!column?.sortable) return;

    const direction = sortConfig?.key === key && sortConfig.direction === 'asc' ? 'desc' : 'asc';
    setSortConfig({ key, direction });
    setSortedData([...data].sort((a, b) => {
      const aVal = a[key];
      const bVal = b[key];
      if (aVal < bVal) return direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return direction === 'asc' ? 1 : -1;
      return 0;
    }));
  };

  const handleSelectAll = () => {
    if (allSelected) {
      onSelectionChange?.([]);
    } else {
      onSelectionChange?.(data.map(getRowKey));
    }
  };

  const handleSelectRow = (row: T) => {
    const key = getRowKey(row);
    if (isSelected(row)) {
      onSelectionChange?.(selectedKeys.filter(k => k !== key));
    } else {
      onSelectionChange?.([...selectedKeys, key]);
    }
  };

  return (
    <div className={cn('w-full overflow-auto rounded-lg border', bordered && 'border-border', className)} data-testid={testId}>
      {loading && <div className="absolute inset-0 bg-bg-primary/50 flex items-center justify-center z-10"><Spinner size="md" /></div>}
      <table className="w-full border-collapse" role="grid">
        <thead className="bg-bg-tertiary/50">
          <tr>
            {selectable && (
              <th className="px-3 py-2 text-center w-12">
                <input
                  type="checkbox"
                  checked={allSelected}
                  indeterminate={someSelected && !allSelected}
                  onChange={handleSelectAll}
                  className="h-4 w-4 rounded border-border text-accent focus:ring-accent"
                  aria-label="全选"
                />
              </th>
            )}
            {columns.map((col) => (
              <th
                key={col.key}
                className={cn(
                  'px-3 py-2 text-left text-xs font-medium text-text-tertiary uppercase tracking-caps',
                  'border-b border-border',
                  col.align && `text-${col.align}`,
                  col.width && `w-[${col.width}]`,
                  col.sortable && 'cursor-pointer select-none hover:text-text-primary',
                  col.fixed === 'left' && 'sticky left-0 z-10 bg-bg-tertiary/50',
                  col.fixed === 'right' && 'sticky right-0 z-10 bg-bg-tertiary/50'
                )}
                style={{ width: col.width }}
                onClick={() => col.sortable && handleSort(col.key)}
              >
                <div className="flex items-center gap-1">
                  {col.header}
                  {col.sortable && sortConfig?.key === col.key && (
                    <span className="text-accent">{sortConfig.direction === 'asc' ? '↑' : '↓'}</span>
                  )}
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sortedData.length === 0 ? (
            <tr>
              <td colSpan={columns.length + (selectable ? 1 : 0)} className="px-3 py-8 text-center text-text-tertiary">
                {loading ? <Spinner size="sm" /> : emptyText}
              </td>
            </tr>
          ) : (
            sortedData.map((row, rowIndex) => (
              <tr key={getRowKey(row)} className={cn(
                'border-b border-border-subtle',
                'hover:bg-bg-tertiary/30',
                'transition-colors duration-100',
                striped && rowIndex % 2 === 1 && 'bg-bg-tertiary/30',
                compact && 'text-sm'
              )}>
                {selectable && (
                  <td className="px-3 py-2 text-center">
                    <input
                      type="checkbox"
                      checked={isSelected(row)}
                      onChange={() => handleSelectRow(row)}
                      className="h-4 w-4 rounded border-border text-accent focus:ring-accent"
                      aria-label={`选择行 ${rowIndex + 1}`}
                    />
                  </td>
                )}
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={cn(
                      'px-3 py-2 text-text-primary',
                      'border-b border-border-subtle last:border-b-0',
                      col.align && `text-${col.align}`,
                      col.fixed === 'left' && 'sticky left-0 z-10 bg-white dark:bg-bg-primary',
                      col.fixed === 'right' && 'sticky right-0 z-10 bg-white dark:bg-bg-primary'
                    )}
                    style={{ width: col.width }}
                  >
                    {col.render ? col.render(row[col.key], row, rowIndex) : String(row[col.key] ?? '')}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
      {pagination && (
        <div className="flex items-center justify-between px-3 py-2 border-t border-border">
          <span className="text-sm text-text-tertiary">
            第 {pagination.page} 页，共 {Math.ceil(pagination.total / pagination.pageSize)} 页
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => pagination.onChange(pagination.page - 1, pagination.pageSize)}
              disabled={pagination.page <= 1}
              className="px-2 py-1 text-sm border border-border rounded hover:bg-bg-tertiary disabled:opacity-40"
            >
              上一页
            </button>
            <button
              type="button"
              onClick={() => pagination.onChange(pagination.page + 1, pagination.pageSize)}
              disabled={pagination.page >= Math.ceil(pagination.total / pagination.pageSize)}
              className="px-2 py-1 text-sm border border-border rounded hover:bg-bg-tertiary disabled:opacity-40"
            >
              下一页
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

Table.displayName = 'Table';

// ============================================================
// KeyValue
// ============================================================

export interface KeyValueProps extends BaseComponentProps {
  /** 数据 */
  data: Record<string, unknown>;
  /** 要显示的键 */
  keys?: string[];
  /** 排除的键 */
  excludeKeys?: string[];
  /** 键标签映射 */
  labels?: Record<string, string>;
  /** 值格式化 */
  formatValue?: (key: string, value: unknown) => React.ReactNode;
  /** 布局 */
  layout?: 'horizontal' | 'vertical';
  /** 键宽度 */
  keyWidth?: string;
}

export function KeyValue({ data, keys, excludeKeys = [], labels = {}, formatValue, layout = 'horizontal', keyWidth = '160px', testId, className }: KeyValueProps) {
  const displayKeys = keys || Object.keys(data).filter(k => !excludeKeys.includes(k));
  const isHorizontal = layout === 'horizontal';

  return (
    <dl className={cn('space-y-2', isHorizontal && 'grid', className)} data-testid={testId} style={isHorizontal ? { gridTemplateColumns: `${keyWidth} 1fr` } : undefined}>
      {displayKeys.map(key => {
        const value = data[key];
        if (value === undefined || value === null) return null;
        
        return (
          <div key={key} className={cn('flex items-start gap-3', isHorizontal ? '' : 'flex-col')}>
            <dt className={cn(
              'font-medium text-text-secondary shrink-0',
              isHorizontal ? 'text-right' : '',
              isHorizontal ? `w-[${keyWidth}]` : ''
            )}>
              {labels[key] || key}
            </dt>
            <dd className="text-text-primary break-words font-mono text-sm">
              {formatValue ? formatValue(key, value) : String(value)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

KeyValue.displayName = 'KeyValue';

// ============================================================
// Collapse
// ============================================================

export interface CollapseProps extends BaseComponentProps {
  /** 是否展开 */
  open?: boolean;
  /** 默认展开 */
  defaultOpen?: boolean;
  /** 标题 */
  title: string;
  /** 标题图标 */
  titleIcon?: React.ReactNode;
  /** 内容 */
  children: React.ReactNode;
  /** 变化回调 */
  onChange?: (open: boolean) => void;
  /** 禁用 */
  disabled?: boolean;
  /** 图标位置 */
  iconPosition?: 'start' | 'end';
}

export function Collapse({ open, defaultOpen = false, title, titleIcon, children, onChange, disabled = false, iconPosition = 'end', testId, className }: CollapseProps) {
  const isControlled = open !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const currentOpen = isControlled ? open : uncontrolledOpen;
  const [contentHeight, setContentHeight] = useState(0);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (contentRef.current) {
      if (currentOpen) {
        setContentHeight(contentRef.current.scrollHeight);
      } else {
        setContentHeight(0);
      }
    }
  }, [currentOpen]);

  const handleToggle = () => {
    if (disabled) return;
    const newOpen = !currentOpen;
    if (!isControlled) setUncontrolledOpen(newOpen);
    onChange?.(newOpen);
  };

  return (
    <div className={cn('rounded-lg border border-border bg-bg-secondary overflow-hidden', className)} data-testid={testId}>
      <button
        type="button"
        onClick={handleToggle}
        disabled={disabled}
        className={cn(
          'w-full flex items-center justify-between px-4 py-3 text-left',
          'hover:bg-bg-tertiary transition-colors duration-150',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset',
          disabled && 'opacity-50 cursor-not-allowed'
        )}
        aria-expanded={currentOpen}
        aria-controls={`${testId}-content`}
      >
        <div className="flex items-center gap-2">
          {titleIcon && iconPosition === 'start' && <span className="text-text-secondary">{titleIcon}</span>}
          <span className="font-medium text-text-primary">{title}</span>
          {titleIcon && iconPosition === 'end' && <span className="text-text-secondary">{titleIcon}</span>}
        </div>
        <ChevronDown
          size={16}
          className={cn(
            'text-text-tertiary transition-transform duration-150',
            currentOpen && 'rotate-180'
          )}
          aria-hidden="true"
        />
      </button>
      <div
        id={`${testId}-content`}
        ref={contentRef}
        className="overflow-hidden transition-all duration-200 ease-standard"
        style={{ maxHeight: currentOpen ? contentHeight : 0 }}
        role="region"
        aria-labelledby={testId}
      >
        <div className="px-4 pb-4 border-t border-border">
          {children}
        </div>
      </div>
    </div>
  );
}

Collapse.displayName = 'Collapse';

// 需要导入 useState, useRef, useEffect
import { useState, useRef, useEffect } from 'react';

export type { BadgeProps, AvatarProps, CodeBlockProps, MarkdownContentProps, TableProps, ColumnDef, KeyValueProps, CollapseProps };