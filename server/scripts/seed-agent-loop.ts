/**
 * seed-agent-loop.ts — 薄包装，导出 main() 入口并在直接运行时调用。
 *
 * 核心逻辑已拆分至 scripts/rsi/ 目录：
 *   - config.ts    配置常量、任务定义、探针文本
 *   - types.ts     TypeScript 接口定义
 *   - executor.ts  核心执行循环、HTTP、重试、历史清理
 *   - probes.ts    探针实现（measure/code/forge）
 *   - state.ts     状态管理、eval-state 快照
 *   - index.ts     入口、CLI 参数解析、调度、汇总报告
 */

export { main } from './rsi/index.js';

// 允许直接运行
if (import.meta.url === `file://${process.argv[1]}`) {
  const { main } = await import('./rsi/index.js');
  main().catch((e) => { console.error('FATAL:', e); process.exit(1); });
}