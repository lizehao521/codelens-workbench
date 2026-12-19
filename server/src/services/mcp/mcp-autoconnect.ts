/**
 * MCP 启动自动连接：把配置里 enabled 的 server 在启动时逐个连上。
 *
 * 缺陷背景：此前必须先手动 POST /connect，能力面板因此恒显「已配置 N 个，健康 0 个」，
 * 使用者看到的是「配了但没生效」。改为启动即连，逐个 best-effort：单个连不上只 warn，
 * 绝不阻断启动（缺省零回归的反面：启动可用性优先于能力完备）。
 *
 * 单独成模块的原因：runtime.ts 行数棘轮零余量，装配代码一律外移，装配点只留一行调用。
 */
import type { McpConfigStore } from './mcp-config.store.js';
import type { McpManagerService } from './mcp-manager.service.js';

/** 逐个连接 enabled 的 server；永不抛出（失败只记 warn）。 */
export async function connectEnabledServers(
  store: Pick<McpConfigStore, 'load'>,
  manager: Pick<McpManagerService, 'connect'>,
): Promise<void> {
  for (const server of store.load()) {
    if (!server.enabled) continue;
    try {
      await manager.connect(server.id);
    } catch (err) {
      console.warn(`[mcp] 自动连接失败 ${server.id}:`, err instanceof Error ? err.message : err);
    }
  }
}
