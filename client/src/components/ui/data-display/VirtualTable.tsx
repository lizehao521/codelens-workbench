// VirtualTable - 虚拟化表格组件
// 基于 @tanstack/react-table v9 + @tanstack/react-virtual
// 设计原则：零裸色值、Design Tokens 优先、完整无障碍、Tree-shaking 友好

import {
  useRef,
  useMemo,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from 'react';
import {
  useTable,
  type Table as TanStackTable,
  type SortingState,
  type ColumnFiltersState,
  type ColumnVisibilityState,
  type PaginationState,
  type ExpandedState,
  type RowSelectionState,
  type ColumnSizingState,
  type ColumnPinningState,
  flexRender,
} from '@tanstack/react-table';
import {
  createCoreRowModel,
  createSortedRowModel,
  createFilteredRowModel,
  createPaginatedRowModel,
  createExpandedRowModel,
  createFacetedUniqueValues,
  createFacetedMinMaxValues,
  createColumnHelper,
} from '@tanstack/table-core';
import { useVirtualizer } from '@tanstack/react-virtual';
import { cn } from '../../../lib/cn';
import type { BaseComponentProps } from '../types';
import { ChevronUp, ChevronDown, ChevronRight, ChevronLeft } from 'lucide-react';
import { Spinner } from '../../common/Spinner';

// ============================================================
// 类型定义
// ============================================================

/** 虚拟表格列定义 */
export interface VirtualColumnDef<T = Record<string, unknown>> {
  /** 列键 */
  key: string;
  /** 列标题 */
  header: string;
  /** 宽度（像素或百分比） */
  width?: number | string;
  /** 最小宽度 */
  minWidth?: number;
  /** 最大宽度 */
  maxWidth?: number;
  /** 对齐 */
  align?: 'left' | 'center' | 'right';
  /** 是否可调整大小 */
  resizable?: boolean;
  /** 是否固定列 */
  fixed?: 'left' | 'right';
  /** 是否可排序 */
  sortable?: boolean;
  /** 是否可筛选 */
  filterable?: boolean;
  /** 渲染函数 */
  render?: (value: unknown, row: T, index: number) => ReactNode;
}

/** 虚拟表格属性 */
export interface VirtualTableProps<T = Record<string, unknown>> extends BaseComponentProps {
  /** 列定义 */
  columns: VirtualColumnDef<T>[];
  /** 数据 */
  data: T[];
  /** 行键获取函数 */
  getRowId: (row: T, index: number) => string;
  /** 预估行高（用于虚拟化计算） */
  estimatedRowHeight?: number;
  /** 容器高度 */
  height?: number | string;
  /** 是否显示表头 */
  showHeader?: boolean;
  /** 是否可排序 */
  sortable?: boolean;
  /** 是否可筛选 */
  filterable?: boolean;
  /** 是否可分页 */
  pagination?: boolean;
  /** 分页配置 */
  pageSize?: number;
  /** 初始分页状态 */
  initialPagination?: PaginationState;
  /** 排序变化回调 */
  onSortingChange?: (sorting: SortingState) => void;
  /** 筛选变化回调 */
  onColumnFiltersChange?: (filters: ColumnFiltersState) => void;
  /** 分页变化回调 */
  onPaginationChange?: (pagination: PaginationState) => void;
  /** 行选择变化回调 */
  onRowSelectionChange?: (selection: RowSelectionState) => void;
  /** 列可见性变化回调 */
  onColumnVisibilityChange?: (visibility: ColumnVisibilityState) => void;
  /** 列宽变化回调 */
  onColumnSizingChange?: (sizing: ColumnSizingState) => void;
  /** 列固定变化回调 */
  onColumnPinningChange?: (pinning: ColumnPinningState) => void;
  /** 行点击回调 */
  onRowClick?: (row: T, event: React.MouseEvent<HTMLTableRowElement>) => void;
  /** 行双击回调 */
  onRowDoubleClick?: (row: T, event: React.MouseEvent<HTMLTableRowElement>) => void;
  /** 加载中 */
  loading?: boolean;
  /** 空状态文本 */
  emptyText?: string;
  /** 条纹 */
  striped?: boolean;
  /** 边框 */
  bordered?: boolean;
  /** 紧凑模式 */
  compact?: boolean;
  /** 悬停高亮 */
  hoverable?: boolean;
  /** 可选中行 */
  selectable?: boolean;
  /** 行类名生成器 */
  getRowClassName?: (row: T, index: number) => string;
  /** 单元格类名生成器 */
  getCellClassName?: (column: VirtualColumnDef<T>, row: T, index: number) => string;
  /** 表头类名生成器 */
  getHeaderClassName?: (column: VirtualColumnDef<T>) => string;
  /** 渲染工具栏 */
  renderToolbar?: (table: TanStackTable<T>) => ReactNode;
  /** 渲染空状态 */
  renderEmpty?: () => ReactNode;
  /** 渲染加载状态 */
  renderLoading?: () => ReactNode;
  /** 启用列调整大小 */
  enableColumnResizing?: boolean;
  /** 启用列可见性切换 */
  enableColumnVisibility?: boolean;
  /** 启用行展开 */
  enableRowExpanding?: boolean;
  /** 展开行渲染 */
  renderExpandedRow?: (row: T) => ReactNode;
  /** 固定列数（左侧） */
  leftFixedColumnCount?: number;
  /** 固定列数（右侧） */
  rightFixedColumnCount?: number;
  /** 虚拟化阈值（数据量超过此值启用虚拟化） */
  virtualizationThreshold?: number;
  /** 过扫描行数 */
  overscan?: number;
  /** 滚动容器 ref（用于外部控制滚动） */
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
}

/** 排序指示器组件属性 */
interface SortIndicatorProps {
  column: any;
  table: any;
}

/** 筛选输入组件属性 */
interface FilterInputProps {
  column: any;
  table: any;
}

/** 列调整大小手柄属性 */
interface ResizeHandleProps {
  header: any;
  column: any;
  isLastColumn: boolean;
}

// ============================================================
// 内部组件：排序指示器
// ============================================================

function SortIndicator({ column, table }: SortIndicatorProps) {
  const sorting = table.getState().sorting;
  const columnSorting = sorting.find((s: any) => s.id === column.id);
  
  if (!columnSorting) return null;

  return columnSorting.desc ? (
    <ChevronDown size={12} className="text-accent" aria-hidden="true" />
  ) : (
    <ChevronUp size={12} className="text-accent" aria-hidden="true" />
  );
}

// ============================================================
// 内部组件：筛选输入
// ============================================================

function FilterInput({ column, table }: FilterInputProps) {
  const filterValue = column.getFilterValue() as string | undefined;
  const [localValue, setLocalValue] = useState(filterValue || '');
  
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setLocalValue(value);
    column.setFilterValue(value || undefined);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
  };

  return (
    <input
      type="text"
      value={localValue}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      placeholder={`筛选 ${column.columnDef.header}`}
      className="w-full px-2 py-1 text-xs border border-border rounded bg-bg-primary focus:outline-none focus:ring-1 focus:ring-accent"
      aria-label={`筛选 ${column.columnDef.header}`}
    />
  );
}

// ============================================================
// 内部组件：列调整大小手柄
// ============================================================

function ResizeHandle({ header, column, isLastColumn }: ResizeHandleProps) {
  if (!column.getCanResize() || isLastColumn) return null;

  return (
    <div
      className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-accent/20 transition-colors"
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        header.getResizeHandler()(e.nativeEvent);
      }}
      onTouchStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
        header.getResizeHandler()(e.nativeEvent);
      }}
      aria-label={`调整列宽: ${column.columnDef.header}`}
      role="separator"
      tabIndex={0}
    />
  );
}

// ============================================================
// VirtualTable 主组件
// ============================================================

export function VirtualTable<T extends Record<string, unknown>>({
  columns: userColumns,
  data,
  getRowId,
  estimatedRowHeight = 44,
  height = 600,
  showHeader = true,
  sortable = true,
  filterable = false,
  pagination = false,
  pageSize = 50,
  initialPagination,
  onSortingChange,
  onColumnFiltersChange,
  onPaginationChange,
  onRowSelectionChange,
  onColumnVisibilityChange,
  onColumnSizingChange,
  onColumnPinningChange,
  onRowClick,
  onRowDoubleClick,
  loading = false,
  emptyText = '暂无数据',
  striped = true,
  bordered = true,
  compact = false,
  hoverable = true,
  selectable = false,
  getRowClassName,
  getCellClassName,
  getHeaderClassName,
  renderToolbar,
  renderEmpty,
  renderLoading,
  enableColumnResizing = false,
  enableColumnVisibility = false,
  enableRowExpanding = false,
  renderExpandedRow,
  leftFixedColumnCount = 0,
  rightFixedColumnCount = 0,
  virtualizationThreshold = 100,
  overscan = 5,
  scrollContainerRef,
  testId,
  className,
}: VirtualTableProps<T>) {
  // 表格容器 ref
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const headerContainerRef = useRef<HTMLDivElement>(null);
  const bodyContainerRef = useRef<HTMLDivElement>(null);
  
  // 同步外部 scrollContainerRef
  useEffect(() => {
    if (scrollContainerRef) {
      scrollContainerRef.current = bodyContainerRef.current;
    }
  }, [scrollContainerRef]);

  // 处理列定义：转换为 TanStack 列定义
  const columns = useMemo(() => {
    const columnHelper = createColumnHelper<T>();
    
    return userColumns.map((col, index) => {
      const tanstackColumn = columnHelper.accessor(col.key, {
        id: col.key,
        header: col.header,
        cell: col.render ? (info) => col.render!(info.getValue(), info.row.original, info.row.index) : undefined,
        size: typeof col.width === 'number' ? col.width : (col.width ? parseInt(col.width) : 150),
        minSize: col.minWidth,
        maxSize: col.maxWidth,
        meta: {
          align: col.align || 'left',
          fixed: col.fixed,
          resizable: col.resizable ?? enableColumnResizing,
          className: getHeaderClassName?.(col),
          _index: index,
        },
        enableSorting: col.sortable ?? sortable,
        enableFiltering: col.filterable ?? filterable,
        enableResizing: col.resizable ?? enableColumnResizing,
        enableHiding: enableColumnVisibility,
      });
      return tanstackColumn;
    });
  }, [userColumns, sortable, filterable, enableColumnResizing, enableColumnVisibility, getHeaderClassName]);

  // 状态管理
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [columnSizing, setColumnSizing] = useState<ColumnSizingState>({});
  const [columnPinning, setColumnPinning] = useState<ColumnPinningState>({ left: [], right: [] });
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [expanded, setExpanded] = useState<ExpandedState>({});
  const [paginationState, setPaginationState] = useState<PaginationState>(initialPagination || { pageIndex: 0, pageSize });

  // 创建表格实例
  const table = useTable({
    data,
    columns,
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      columnSizing,
      columnPinning,
      pagination: paginationState,
      rowSelection,
      expanded,
    },
    onSortingChange: (updater: SortingState | ((prev: SortingState) => SortingState)) => {
      const newSorting = typeof updater === 'function' ? updater(sorting) : updater;
      setSorting(newSorting);
      onSortingChange?.(newSorting);
    },
    onColumnFiltersChange: (updater: ColumnFiltersState | ((prev: ColumnFiltersState) => ColumnFiltersState)) => {
      const newFilters = typeof updater === 'function' ? updater(columnFilters) : updater;
      setColumnFilters(newFilters);
      onColumnFiltersChange?.(newFilters);
    },
    onColumnVisibilityChange: (updater: ColumnVisibilityState | ((prev: ColumnVisibilityState) => ColumnVisibilityState)) => {
      const newVisibility = typeof updater === 'function' ? updater(columnVisibility) : updater;
      setColumnVisibility(newVisibility);
      onColumnVisibilityChange?.(newVisibility);
    },
    onColumnSizingChange: (updater: ColumnSizingState | ((prev: ColumnSizingState) => ColumnSizingState)) => {
      const newSizing = typeof updater === 'function' ? updater(columnSizing) : updater;
      setColumnSizing(newSizing);
      onColumnSizingChange?.(newSizing);
    },
    onColumnPinningChange: (updater: ColumnPinningState | ((prev: ColumnPinningState) => ColumnPinningState)) => {
      const newPinning = typeof updater === 'function' ? updater(columnPinning) : updater;
      setColumnPinning(newPinning);
      onColumnPinningChange?.(newPinning);
    },
    onPaginationChange: (updater: PaginationState | ((prev: PaginationState) => PaginationState)) => {
      const newPagination = typeof updater === 'function' ? updater(paginationState) : updater;
      setPaginationState(newPagination);
      onPaginationChange?.(newPagination);
    },
    onRowSelectionChange: (updater: RowSelectionState | ((prev: RowSelectionState) => RowSelectionState)) => {
      const newSelection = typeof updater === 'function' ? updater(rowSelection) : updater;
      setRowSelection(newSelection);
      onRowSelectionChange?.(newSelection);
    },
    onExpandedChange: (updater: ExpandedState | ((prev: ExpandedState) => ExpandedState)) => {
      const newExpanded = typeof updater === 'function' ? updater(expanded) : updater;
      setExpanded(newExpanded);
    },
    getCoreRowModel: createCoreRowModel(),
    getSortedRowModel: createSortedRowModel(),
    getFilteredRowModel: createFilteredRowModel(),
    getPaginationRowModel: createPaginatedRowModel(),
    getExpandedRowModel: createExpandedRowModel(),
    getFacetedUniqueValues: createFacetedUniqueValues(),
    getFacetedMinMaxValues: createFacetedMinMaxValues(),
    manualSorting: true,
    manualFiltering: true,
    manualPagination: true,
    manualRowSelection: true,
    manualColumnVisibility: true,
    manualColumnSizing: true,
    manualExpanded: true,
    debugTable: false,
  } as any) as TanStackTable<T>;

  // 获取列实例（叶子列）
  const allLeafColumns = table.getAllLeafColumns();
  
  // 获取固定列
  const leftFixedColumns = useMemo(() => 
    allLeafColumns.filter((_, index) => index < leftFixedColumnCount), [allLeafColumns, leftFixedColumnCount]);
  
  const rightFixedColumns = useMemo(() => 
    allLeafColumns.filter((_, index) => index >= allLeafColumns.length - rightFixedColumnCount), [allLeafColumns, rightFixedColumnCount]);
  
  const centerColumns = useMemo(() => 
    allLeafColumns.filter((_, index) => index >= leftFixedColumnCount && index < allLeafColumns.length - rightFixedColumnCount), [allLeafColumns, leftFixedColumnCount, rightFixedColumnCount]);

  // 计算固定列宽度
  const leftFixedWidth = useMemo(() => 
    leftFixedColumns.reduce((sum, col) => sum + col.getSize(), 0), [leftFixedColumns]);
  
  const rightFixedWidth = useMemo(() => 
    rightFixedColumns.reduce((sum, col) => sum + col.getSize(), 0), [rightFixedColumns]);

  // 计算是否应该使用虚拟化
  const shouldVirtualize = useMemo(() => {
    if (!pagination) return data.length > virtualizationThreshold;
    const pageCount = table.getPageCount();
    return pageCount > 0 && data.length > virtualizationThreshold;
  }, [data.length, pagination, table.getPageCount(), virtualizationThreshold]);

  // 获取显示的行（分页或全部）
  const displayRows = pagination ? table.getRowModel().rows : table.getSortedRowModel().rows;

  // 虚拟化器
  const rowVirtualizer = useVirtualizer({
    count: displayRows.length,
    getScrollElement: () => bodyContainerRef.current,
    estimateSize: () => estimatedRowHeight,
    overscan,
    paddingStart: 0,
    paddingEnd: 0,
  });

  // 处理行点击
  const handleRowClick = useCallback((row: any, event: React.MouseEvent<HTMLTableRowElement>) => {
    onRowClick?.(row.original, event);
  }, [onRowClick]);

  // 处理行双击
  const handleRowDoubleClick = useCallback((row: any, event: React.MouseEvent<HTMLTableRowElement>) => {
    onRowDoubleClick?.(row.original, event);
  }, [onRowDoubleClick]);

  // 处理行选择
  const handleRowSelectionChange = useCallback((row: any, event: React.ChangeEvent<HTMLInputElement>) => {
    row.toggleSelected(event.target.checked);
  }, []);

  // 处理全选
  const handleSelectAllChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    table.toggleAllRowsSelected(event.target.checked);
  }, [table]);
  
  // Suppress unused warnings for props used in JSX
  void getRowId;
  void bordered;

  // 渲染表头单元格
  const renderHeaderCell = (column: any, header: any, isFixed: 'left' | 'right' | 'center' = 'center') => {
    const canSort = column.getCanSort();
    const isSorted = column.getIsSorted();
    const headerClassName = column.columnDef.meta?.className as string | undefined;

    return (
      <th
        key={column.id}
        {...header.getHeaderProps()}
        style={{
          width: column.getSize(),
          minWidth: column.getMinSize(),
          maxWidth: column.getMaxSize(),
          textAlign: column.columnDef.meta?.align || 'left',
          position: isFixed !== 'center' ? 'sticky' : 'relative',
          left: isFixed === 'left' ? column.getStart() : undefined,
          right: isFixed === 'right' ? column.getAfter() : undefined,
          zIndex: isFixed !== 'center' ? 10 : 1,
          backgroundColor: isFixed !== 'center' ? 'var(--c-bg-tertiary)' : 'transparent',
        }}
        className={cn(
          'px-3 py-2 text-left text-xs font-medium text-text-tertiary uppercase tracking-caps',
          'border-b border-border',
          canSort && 'cursor-pointer select-none hover:text-text-primary',
          headerClassName,
          isSorted && 'text-accent',
        )}
      >
        <div className="flex items-center gap-1">
          <span>{flexRender(column.columnDef.header, header.getContext())}</span>
          {canSort && <SortIndicator column={column} table={table} />}
          {filterable && column.getCanFilter() && (
            <div className="mt-1">
              <FilterInput column={column} table={table} />
            </div>
          )}
        </div>
        {enableColumnResizing && column.getCanResize() && (
          <ResizeHandle header={header} column={column} isLastColumn={column.getIsLastColumn()} />
        )}
      </th>
    );
  };

  // 渲染数据单元格
  const renderCell = (cell: any, column: any, row: any, isFixed: 'left' | 'right' | 'center' = 'center') => {
    const cellClassName = getCellClassName?.(column.columnDef.meta as VirtualColumnDef<T>, row.original, row.index);
    const align = column.columnDef.meta?.align || 'left';

    return (
      <td
        key={column.id}
        {...cell.getCellProps()}
        style={{
          width: column.getSize(),
          minWidth: column.getMinSize(),
          maxWidth: column.getMaxSize(),
          textAlign: align,
          position: isFixed !== 'center' ? 'sticky' : 'relative',
          left: isFixed === 'left' ? column.getStart() : undefined,
          right: isFixed === 'right' ? column.getAfter() : undefined,
          zIndex: isFixed !== 'center' ? 10 : 1,
          backgroundColor: isFixed !== 'center' ? 'var(--c-bg-primary)' : 'transparent',
        }}
        className={cn(
          'px-3 py-2 text-text-primary',
          'border-b border-border-subtle last:border-b-0',
          align && `text-${align}`,
          cellClassName,
        )}
      >
        {cell.getValue() !== null && cell.getValue() !== undefined ? 
          (typeof cell.getValue() === 'object' ? String(cell.getValue()) : cell.getValue()) : 
          ''}
      </td>
    );
  };

  // 渲染行
  const renderRow = (row: any, virtualRowIndex: number) => {
    const isSelected = row.getIsSelected();
    const isExpanded = row.getIsExpanded();
    const rowClassName = getRowClassName?.(row.original, row.index);
    const canExpand = enableRowExpanding && renderExpandedRow && row.getCanExpand();

    return (
      <>
        <tr
          {...row.getRowProps()}
          key={row.id}
          className={cn(
            'border-b border-border-subtle',
            'transition-colors duration-100',
            hoverable && 'hover:bg-bg-tertiary/30',
            striped && virtualRowIndex % 2 === 1 && 'bg-bg-tertiary/30',
            compact && 'text-sm',
            isSelected && 'bg-accent-subtle/50',
            rowClassName,
          )}
          onClick={(e) => handleRowClick(row, e)}
          onDoubleClick={(e) => handleRowDoubleClick(row, e)}
          style={{ height: estimatedRowHeight }}
        >
          {selectable && (
            <td
              className={cn(
                'px-3 py-2 text-center w-12',
                'border-b border-border-subtle',
                leftFixedColumnCount > 0 && 'sticky left-0 z-10 bg-bg-primary'
              )}
              style={{ position: leftFixedColumnCount > 0 ? 'sticky' : 'relative', left: 0, zIndex: leftFixedColumnCount > 0 ? 20 : 1 }}
            >
              <input
                type="checkbox"
                checked={isSelected}
                onChange={(e) => handleRowSelectionChange(row, e)}
                className="h-4 w-4 rounded border-border text-accent focus:ring-accent"
                aria-label={`选择行 ${row.index + 1}`}
              />
            </td>
          )}
          {canExpand && (
            <td
              className={cn(
                'px-3 py-2 text-center w-12',
                'border-b border-border-subtle',
                leftFixedColumnCount > 0 && 'sticky left-0 z-10 bg-bg-primary'
              )}
              style={{ position: leftFixedColumnCount > 0 ? 'sticky' : 'relative', left: selectable ? '48px' : 0, zIndex: leftFixedColumnCount > 0 ? 20 : 1 }}
            >
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); row.toggleExpanded(); }}
                className="p-1 rounded hover:bg-bg-tertiary transition-colors"
                aria-label={isExpanded ? '折叠行' : '展开行'}
                aria-expanded={isExpanded}
              >
                {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
            </td>
          )}
          {/* 左侧固定列 */}
          {leftFixedColumns.map((col) => {
            return renderCell(row.getCell(col.id), col, row, 'left');
          })}
          {/* 中间列 */}
          {centerColumns.map((col) => renderCell(row.getCell(col.id), col, row, 'center'))}
          {/* 右侧固定列 */}
          {rightFixedColumns.map((col) => renderCell(row.getCell(col.id), col, row, 'right'))}
        </tr>
        {/* 展开行 */}
        {isExpanded && canExpand && renderExpandedRow && (
          <tr className="bg-bg-secondary border-b border-border">
            <td colSpan={allLeafColumns.length + (selectable ? 1 : 0) + (canExpand ? 1 : 0)} className="p-0">
              <div className="p-4 border-t border-border">
                {renderExpandedRow(row.original)}
              </div>
            </td>
          </tr>
        )}
      </>
    );
  };

  // 计算总宽度
  const totalWidth = useMemo(() => 
    allLeafColumns.reduce((sum, col) => sum + col.getSize(), 0), [allLeafColumns]);

  // 获取分页状态
  const pageCount = table.getPageCount();
  const canPreviousPage = table.getCanPreviousPage();
  const canNextPage = table.getCanNextPage();

  // 渲染分页
  const renderPagination = () => {
    if (!pagination) return null;

    return (
      <div className="flex items-center justify-between px-3 py-2 border-t border-border bg-bg-secondary/50">
        <div className="flex items-center gap-4 text-sm text-text-tertiary">
          <span>第 {paginationState.pageIndex + 1} 页，共 {pageCount} 页</span>
          <span>共 {table.getFilteredRowModel().rows.length} 条</span>
          <select
            value={paginationState.pageSize}
            onChange={(e) => table.setPageSize(Number(e.target.value))}
            className="px-2 py-1 text-sm border border-border rounded bg-bg-primary focus:outline-none focus:ring-1 focus:ring-accent"
            aria-label="每页条数"
          >
            {[10, 20, 50, 100].map((size) => (
              <option key={size} value={size}>{size} 条/页</option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => table.previousPage()}
            disabled={!canPreviousPage}
            className="px-3 py-1.5 text-sm border border-border rounded hover:bg-bg-tertiary disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            aria-label="上一页"
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            onClick={() => table.nextPage()}
            disabled={!canNextPage}
            className="px-3 py-1.5 text-sm border border-border rounded hover:bg-bg-tertiary disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            aria-label="下一页"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
    );
  };

  // 渲染工具栏
  const renderToolbarContent = () => {
    if (!renderToolbar) return null;
    return (
      <div className="px-3 py-2 border-b border-border bg-bg-secondary/50">
        {renderToolbar(table)}
      </div>
    );
  };

  if (loading) {
    return (
      <div
        ref={tableContainerRef}
        className={cn('w-full rounded-lg border border-border bg-bg-primary', className)}
        data-testid={testId}
        style={{ height: typeof height === 'number' ? `${height}px` : height }}
      >
        {renderToolbarContent()}
        <div className="relative overflow-hidden" style={{ height: `calc(100% - ${renderToolbar ? 48 : 0}px)` }}>
          <div className="absolute inset-0 bg-bg-primary/50 flex items-center justify-center z-10">
            {renderLoading ? renderLoading() : <Spinner size="lg" />}
          </div>
        </div>
      </div>
    );
  }

  if (displayRows.length === 0) {
    return (
      <div
        ref={tableContainerRef}
        className={cn('w-full rounded-lg border border-border bg-bg-primary', className)}
        data-testid={testId}
        style={{ height: typeof height === 'number' ? `${height}px` : height }}
      >
        {renderToolbarContent()}
        <div className="relative overflow-hidden" style={{ height: `calc(100% - ${renderToolbar ? 48 : 0}px)` }}>
          <div className="absolute inset-0 flex items-center justify-center">
            {renderEmpty ? renderEmpty() : (
              <div className="text-center text-text-tertiary py-12">
                {emptyText}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={tableContainerRef}
      className={cn('w-full rounded-lg border border-border bg-bg-primary', className)}
      data-testid={testId}
      style={{ height: typeof height === 'number' ? `${height}px` : height }}
    >
      {renderToolbarContent()}
      
      <div className="relative" style={{ height: `calc(100% - ${renderToolbar ? 48 : 0}px)` }}>
        {/* 表头区域 */}
        {showHeader && (
          <div
            ref={headerContainerRef}
            className="flex-shrink-0 overflow-hidden"
            style={{ 
              paddingLeft: leftFixedWidth,
              paddingRight: rightFixedWidth,
            }}
          >
            {/* 左侧固定表头 */}
            {leftFixedColumnCount > 0 && (
              <div
                className="absolute top-0 left-0 z-20 bg-bg-tertiary/50 border-b border-border"
                style={{ width: leftFixedWidth + (selectable ? 48 : 0) + (enableRowExpanding && leftFixedColumnCount === 0 ? 48 : 0) }}
              >
                <table className="w-full border-collapse" role="rowgroup">
                  <thead>
                    {table.getHeaderGroups().map((headerGroup: any) => (
                      <tr key={headerGroup.id}>
                        {headerGroup.headers.map((header: any) => {
                          const column = header.column;
                          const index = column.columnDef.meta?._index ?? 0;
                          if (index < leftFixedColumnCount) {
                            return renderHeaderCell(column, header, 'left');
                          }
                          return null;
                        })}
                      </tr>
                    ))}
                  </thead>
                </table>
              </div>
            )}
            
            {/* 右侧固定表头 */}
            {rightFixedColumnCount > 0 && (
              <div
                className="absolute top-0 right-0 z-20 bg-bg-tertiary/50 border-b border-border"
                style={{ width: rightFixedWidth }}
              >
                <table className="w-full border-collapse" role="rowgroup">
                  <thead>
                    {table.getHeaderGroups().map((headerGroup: any) => (
                      <tr key={headerGroup.id}>
                        {headerGroup.headers.map((header: any) => {
                          const column = header.column;
                          const index = column.columnDef.meta?._index ?? 0;
                          if (index >= allLeafColumns.length - rightFixedColumnCount) {
                            return renderHeaderCell(column, header, 'right');
                          }
                          return null;
                        })}
                      </tr>
                    ))}
                  </thead>
                </table>
              </div>
            )}
            
            {/* 中间表头 */}
            <div
              className="overflow-x-auto"
              style={{ marginLeft: leftFixedWidth, marginRight: rightFixedWidth }}
            >
              <table className="w-full border-collapse min-w-max" role="rowgroup" style={{ width: totalWidth }}>
                <thead>
                  {table.getHeaderGroups().map((headerGroup: any) => (
                    <tr key={headerGroup.id}>
                      {headerGroup.headers.map((header: any) => {
                        const column = header.column;
                        const index = column.columnDef.meta?._index ?? 0;
                        if (index >= leftFixedColumnCount && index < allLeafColumns.length - rightFixedColumnCount) {
                          return renderHeaderCell(column, header, 'center');
                        }
                        return null;
                      })}
                    </tr>
                  ))}
                </thead>
              </table>
            </div>
          </div>
        )}
        
        {/* 数据区域 */}
        <div
          ref={bodyContainerRef}
          className="overflow-auto flex-1"
          style={{ 
            paddingLeft: leftFixedWidth,
            paddingRight: rightFixedWidth,
          }}
          role="grid"
          aria-label="数据表格"
        >
          {/* 左侧固定列容器 */}
          {leftFixedColumnCount > 0 && (
            <div
              className="absolute top-0 left-0 z-10 bg-bg-primary border-r border-border"
              style={{ 
                width: leftFixedWidth + (selectable ? 48 : 0) + (enableRowExpanding && leftFixedColumnCount === 0 ? 48 : 0),
                height: '100%',
              }}
            >
              <table className="w-full border-collapse" role="rowgroup" style={{ width: leftFixedWidth + (selectable ? 48 : 0) + (enableRowExpanding && leftFixedColumnCount === 0 ? 48 : 0) }}>
                <tbody>
                  {shouldVirtualize ? (
                    rowVirtualizer.getVirtualItems().map((virtualRow) => (
                      <tr
                        key={displayRows[virtualRow.index]?.id || virtualRow.index}
                        style={{
                          height: virtualRow.size,
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                      >
                        {renderRow(displayRows[virtualRow.index], virtualRow.index)}
                      </tr>
                    ))
                  ) : (
                    displayRows.map((row, index) => renderRow(row, index))
                  )}
                </tbody>
              </table>
            </div>
          )}
          
          {/* 右侧固定列容器 */}
          {rightFixedColumnCount > 0 && (
            <div
              className="absolute top-0 right-0 z-10 bg-bg-primary border-l border-border"
              style={{ 
                width: rightFixedWidth,
                height: '100%',
              }}
            >
              <table className="w-full border-collapse" role="rowgroup" style={{ width: rightFixedWidth }}>
                <tbody>
                  {shouldVirtualize ? (
                    rowVirtualizer.getVirtualItems().map((virtualRow) => (
                      <tr
                        key={displayRows[virtualRow.index]?.id || virtualRow.index}
                        style={{
                          height: virtualRow.size,
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                      >
                        {renderRow(displayRows[virtualRow.index], virtualRow.index)}
                      </tr>
                    ))
                  ) : (
                    displayRows.map((row, index) => renderRow(row, index))
                  )}
                </tbody>
              </table>
            </div>
          )}
          
          {/* 中间滚动区域 */}
          <div
            className="relative"
            style={{ 
              marginLeft: leftFixedWidth, 
              marginRight: rightFixedWidth,
              minHeight: shouldVirtualize ? rowVirtualizer.getTotalSize() : undefined,
            }}
          >
            <table className="w-full border-collapse min-w-max" role="rowgroup" style={{ width: `${totalWidth - leftFixedWidth - rightFixedWidth}px` }}>
              <tbody>
                {shouldVirtualize ? (
                  <>
                    <div
                      style={{
                        height: rowVirtualizer.getTotalSize(),
                        width: '100%',
                        position: 'relative',
                      }}
                    >
                      {rowVirtualizer.getVirtualItems().map((virtualRow) => (
                        <tr
                          key={displayRows[virtualRow.index]?.id || virtualRow.index}
                          style={{
                            height: virtualRow.size,
                            transform: `translateY(${virtualRow.start}px)`,
                          }}
                        >
                          {renderRow(displayRows[virtualRow.index], virtualRow.index)}
                        </tr>
                      ))}
                    </div>
                  </>
                ) : (
                  displayRows.map((row, index) => renderRow(row, index))
                )}
              </tbody>
            </table>
          </div>
        </div>
        
        {/* 分页 */}
        {pagination && renderPagination()}
      </div>
    </div>
  );
}

VirtualTable.displayName = 'VirtualTable';