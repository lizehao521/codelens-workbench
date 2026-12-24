/**
 * R25-C1 · MCP_HEARTBEAT_INTERVAL_MS 配置接线判据
 *
 * 诊断（轮 25 · 配置空转）：
 *   env.ts 解析并映射 config.mcpHeartbeatIntervalMs（README：运行时夹在 5000-300000；0 = 默认 30000），
 *   McpManagerService 构造器也已有 `{ heartbeatIntervalMs }` 选项（缺省 30_000），
 *   但 runtime.ts:386 构造时没传 → 用户改 env 心跳恒 30s（文档写了 ≠ 运行时生效）。
 *
 * 判据：
 *   1) envSchema 默认 30000；
 *   2) env → config.mcpHeartbeatIntervalMs（0 → 30000 / 10 → 5000 / 999999 → 300000 / 12345 → 12345）；
 *   3) McpManagerService 构造器采用传入的 heartbeatIntervalMs（缺省仍 30_000）；
 *   4) runtime.ts 真的把 config.mcpHeartbeatIntervalMs 传进 McpManagerService。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpConfigStore } from '../src/services/mcp/mcp-config.store.js';
import { McpManagerService } from '../src/services/mcp/mcp-manager.service.js';
import { ToolRegistry } from '../src/services/tools/registry.service.js';
import { envSchema } from '../src/config/env.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, '..');

afterEach(() => {
  delete process.env.MCP_HEARTBEAT_INTERVAL_MS;
  vi.resetModules();
});

describe('R25-C1 · MCP 心跳间隔配置接线（MCP_HEARTBEAT_INTERVAL_MS）', () => {
  it('envSchema 默认 30000', () => {
    expect(envSchema.parse({}).MCP_HEARTBEAT_INTERVAL_MS).toBe(30000);
  });

  it.each([
    ['0', 30000],
    ['10', 5000],
    ['999999', 300000],
    ['12345', 12345],
  ])('env → config.mcpHeartbeatIntervalMs（%s → %d，夹在 5000-300000）', async (raw, expected) => {
    vi.resetModules();
    process.env.MCP_HEARTBEAT_INTERVAL_MS = raw;
    const { config } = await import('../src/config/env.js');
    expect(config.mcpHeartbeatIntervalMs).toBe(expected);
  });

  it('McpManagerService 构造器采用 heartbeatIntervalMs（缺省仍 30_000）', () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'codelens-mcp-hb-'));
    try {
      const store = new McpConfigStore(path.join(tmp, 'mcp-servers.json'));
      const registry = new ToolRegistry();
      const custom = new McpManagerService(store, registry, { heartbeatIntervalMs: 1234 });
      const byDefault = new McpManagerService(store, registry);
      expect((custom as unknown as { heartbeatIntervalMs: number }).heartbeatIntervalMs).toBe(1234);
      expect((byDefault as unknown as { heartbeatIntervalMs: number }).heartbeatIntervalMs).toBe(30_000);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('runtime.ts 把 config.mcpHeartbeatIntervalMs 传进 McpManagerService（配置真接线）', () => {
    const runtime = readFileSync(path.join(serverRoot, 'src/runtime.ts'), 'utf8');
    expect(runtime, 'runtime.ts 未把 config.mcpHeartbeatIntervalMs 传给 McpManagerService').toContain(
      'heartbeatIntervalMs: config.mcpHeartbeatIntervalMs',
    );
    const env = readFileSync(path.join(serverRoot, 'src/config/env.ts'), 'utf8');
    expect(env).toContain('mcpHeartbeatIntervalMs: Math.min(300_000, Math.max(5_000, positiveOr(env.MCP_HEARTBEAT_INTERVAL_MS, 30_000)))');
  });
});
