// UI 组件库 v1.0 - 统一导出入口
// 设计原则：零裸色值、Design Tokens 优先、TypeScript 严格模式、Tree-shaking 友好

// ============================================================
// Primitives - 原子组件（无状态、纯展示）
// ============================================================
export { Box } from './primitives/Box';
export type { BoxProps } from './primitives/Box';

export { Text } from './primitives/Text';
export type { TextProps, TextAs } from './primitives/Text';

export { Icon } from './primitives/Icon';
export type { IconProps } from './primitives/Icon';

export { Divider } from './primitives/Divider';
export type { DividerProps } from './primitives/Divider';

export { VisuallyHidden } from './primitives/VisuallyHidden';
export type { VisuallyHiddenProps } from './primitives/VisuallyHidden';

// ============================================================
// Base - 基础交互组件
// ============================================================
export { Button, type ButtonProps, type ButtonVariant, type ButtonSize } from './base/Button';
export { IconButton, type IconButtonProps } from './base/IconButton';
export { Input, type InputProps } from './base/Input';
export { Textarea, type TextareaProps } from './base/Textarea';
export { Select, type SelectProps, type SelectOption, type SelectGroup } from './base/Select';
export { Checkbox, type CheckboxProps } from './base/Checkbox';
export { Radio, RadioGroup, type RadioProps, type RadioGroupProps } from './base/Radio';
export { Switch, type SwitchProps } from './base/Switch';
export { Label } from './base/Label';
export { FormField, type FormFieldProps } from './base/FormField';

// ============================================================
// Feedback - 反馈组件
// ============================================================
export { Toast, ToastContainer, type ToastProps, type ToastVariant } from './feedback/Toast';
export { Alert, type AlertProps, type AlertVariant } from './feedback/Alert';
export { Skeleton, CardSkeleton, ToolCallCardSkeleton, type SkeletonProps } from './feedback/Skeleton';
export { Spinner, type SpinnerProps, type SpinnerSize } from './feedback/Spinner';
export { Progress, type ProgressProps } from './feedback/Progress';
export { EmptyState, NewSessionEmptyState, type EmptyStateProps } from './feedback/EmptyState';

// ============================================================
// Data Display - 数据展示组件
// ============================================================
export { Badge, StatusBadge, type BadgeProps, type BadgeTone, type BadgeSize, type BadgeVariant, type StatusBadgeTone } from './data-display/Badge';
export { Avatar, type AvatarProps } from './data-display/Avatar';
export { CodeBlock, type CodeBlockProps } from './data-display/CodeBlock';
export { MarkdownContent, type MarkdownContentProps } from './data-display/MarkdownContent';
export { Table, type TableProps, type ColumnDef } from './data-display/Table';
export { VirtualTable, type VirtualTableProps, type VirtualColumnDef } from './data-display/VirtualTable';
export { EChart, type EChartProps } from './data-display/EChart';
export { EChartTrend } from './data-display/EChartTrend';
export { EChartPassRate } from './data-display/EChartPassRate';
export { KeyValue, type KeyValueProps } from './data-display/KeyValue';
export { Collapse, type CollapseProps } from './data-display/Collapse';

// ============================================================
// Layout - 布局组件
// ============================================================
export { Card, CardHeader, CardContent, CardFooter, type CardProps } from './layout/Card';
export { Flex, type FlexProps } from './layout/Flex';
export { Grid, type GridProps } from './layout/Grid';
export { Container, type ContainerProps } from './layout/Container';
export { ScrollArea, type ScrollAreaProps } from './layout/ScrollArea';
export { Separator, type SeparatorProps } from './layout/Separator';

// ============================================================
// Navigation - 导航组件
// ============================================================
export { Tabs, type TabsProps, type TabItem } from './navigation/Tabs';
export { Breadcrumb, type BreadcrumbProps, type BreadcrumbItem } from './navigation/Breadcrumb';
export { Pagination, type PaginationProps } from './navigation/Pagination';
export { MobileTabBar, type MobileTabBarProps } from './navigation/MobileTabBar';

// ============================================================
// Overlay - 浮层组件
// ============================================================
export { Modal, type ModalProps, type ModalSize } from './overlay/Modal';
export { Dialog, type DialogProps } from './overlay/Dialog';
export { Popover, type PopoverProps } from './overlay/Popover';
export { Tooltip, type TooltipProps } from './overlay/Tooltip';
export { DropdownMenu, type DropdownMenuProps, type DropdownMenuItem } from './overlay/DropdownMenu';
export { ActionSheet, type ActionSheetProps } from './overlay/ActionSheet';

// ============================================================
// Form - 表单组合组件
// ============================================================
export { Form, type FormProps, type FormValues } from './form/Form';
export { FieldArray, type FieldArrayProps } from './form/FieldArray';
export { FieldGroup, type FieldGroupProps } from './form/FieldGroup';
export { MonacoEditor, type MonacoEditorProps } from './form/MonacoEditor';

// ============================================================
// Types - 共享类型定义
// ============================================================
export * from './types';

// ============================================================
// Hooks - 组件库配套 Hooks
// ============================================================
export { useFocusTrap } from '../../hooks/useFocusTrap';
export { useClickOutside } from '../../hooks/useClickOutside';
export { useMediaQuery } from '../../hooks/useMediaQuery';