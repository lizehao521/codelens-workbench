// API 汇总入口 —— 各域实现在同目录 api-*.ts（docs/agent/spec.md §5 端点清单，22 个可调用端点）
//
// 拆分原则：每个域一个文件，只依赖 api-http.ts 与 ../types；本文件只做再导出，
// 保证所有调用方的 `import { ... } from '../services/api'` 保持不变。

// 统一出口：除各域再导出外，显式补上 HTTP 基础件（get/send/ApiError），
// 使业务层只需 `from '../services/api'`，不再深链 api-http.ts。
export { ApiError, get, send } from './api-http';
// 网络层辅助（NetworkError / RetryOptions 等）业务层零消费，再导出并非消费者需求，
// 仅为满足 F-16 全覆盖判据「每个 api-*.ts 都被再导出」（NetworkError 另被 api-http 内部复用）。
export * from './api-network';

export * from './api-providers';
export * from './api-sessions';
export * from './api-tools';
export * from './api-agent';
export * from './api-mcp';
export * from './api-sandbox';
export * from './api-observability';
export * from './api-judge';
export * from './api-rsi';
export * from './api-rsi-product';
export * from './api-proactive';
export * from './api-policy';
export * from './api-plans';
