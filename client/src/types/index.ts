// CodeLens 全局类型定义 —— 与 docs/agent/openapi.yaml、spec.md §5/§6 对齐
// v2.0：CodeLens 由「代码分析应用」演进为「通用 Agent 工具调用平台」
// 批次 2.2：跨端共享枚举/请求体以 `@contracts/*`（server/src/types/contracts）为唯一来源。
// R149-B4：index.ts 保留为纯聚合入口（export * 重导出），既有 import 零变化。

export * from './core';
export * from './session';
export * from './tools';
export * from './run-report';
export * from './run-audit';
export * from './message';
export * from './approvals';
export * from './settings';
export * from './sse';
export * from './chat';

// 批次 2.2 契约单一来源：聚合入口显式钉住跨端共享枚举/请求体的来源（与分片内的 import 同源同符号）。
export type { AgentStreamRequest } from '@contracts/agent-stream';
export type { ChannelMode, ThinkingLevel } from '@contracts/session';
