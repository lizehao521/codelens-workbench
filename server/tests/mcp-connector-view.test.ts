/**
 * 轮 26 · MCP 连接器契约面收口（视图诚实化 + enabled 语义落地）
 *
 * 钉住四条（改前全部无判据 → 首跑红）：
 *  1. PATCH enabled=false 必须断开并把其工具从注册表摘除（openapi 契约：旧实现只改 store，
 *     已连接 server 被禁用后仍对模型可见可调用 → AC-12「未连接不可见」失效）。
 *  2. connect 成功 → 持久化 enabled=true；connect 失败 → 不持久化（旧实现在视图里伪造
 *     enabled:true 而 store 仍 false：重启 connectEnabled() 不连、心跳断连后
 *     #scheduleReconnect 因 config.enabled=false 直接 return → 永不重连）。
 *  3. disconnect → 持久化 enabled=false（断开 = 停用；重启不会自动连回）。
 *  4. 视图三字段来自真值：lastError 不再恒 null（客户端 McpZone 仍在渲染它）、connectedAt 是
 *     连接完成时刻（不再是每次请求的 Date.now()）、statusOf 四态（connecting / failed 此前不可达）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/mcp-connector-view.test.ts
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Request, Response } from 'express';
import { McpController } from '../src/controllers/mcp.controller.js';
import { McpConfigStore } from '../src/services/mcp/mcp-config.store.js';
import { McpManagerService } from '../src/services/mcp/mcp-manager.service.js';
import { ToolRegistry } from '../src/services/tools/registry.service.js';
import { AppError } from '../src/utils/errors.js';

// 本文件含一次真实 stdio 握手（单条约 3–8s）：给足上限，别让机器负载决定用例成败。
vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });

const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-mcp-server.mjs');

interface Captured {
  status?: number;
  body?: Record<string, unknown>;
}

function fakeRes(): { res: Response; captured: Captured } {
  const captured: Captured = {};
  const res = {
    status(code: number) {
      captured.status = code;
      return this;
    },
    json(body: Record<string, unknown>) {
      captured.body = body;
      return this;
    },
  } as unknown as Response;
  return { res, captured };
}

function reqOf(params: Record<string, string>, body?: unknown): Request {
  return { params, body } as unknown as Request;
}

/** 控制器只用 manager 的 10 个方法；用假实现把「契约」与「真实子进程」解耦。 */
class FakeManager {
  connected = new Set<string>();
  disconnectCalls: string[] = [];
  connectResult: { status: 'connected' | 'failed'; tools: string[]; error?: string } = {
    status: 'connected',
    tools: ['mcp.srv.echo'],
  };
  lastError: string | null = null;
  connectedAt: number | null = null;
  statusOf(id: string): string {
    return this.connected.has(id) ? 'connected' : this.lastError ? 'failed' : 'disconnected';
  }
  capabilitiesOf(): { tools: boolean; resources: boolean; prompts: boolean } {
    return { tools: true, resources: false, prompts: false };
  }
  toolCacheOf(): unknown[] {
    return [];
  }
  lastHeartbeat(): number | null {
    return null;
  }
  reconnectAttempts(): number {
    return 0;
  }
  toolsOf(): string[] {
    return [];
  }
  async connect(id: string): Promise<{ status: string; tools: string[]; error?: string }> {
    if (this.connectResult.status === 'connected') this.connected.add(id);
    else this.lastError = this.connectResult.error ?? 'failed';
    return this.connectResult;
  }
  async disconnect(id: string): Promise<{ status: string; tools: string[] }> {
    this.disconnectCalls.push(id);
    this.connected.delete(id);
    this.lastError = null;
    return { status: 'disconnected', tools: [] };
  }
  lastErrorOf(): string | null {
    return this.lastError;
  }
  connectedAtOf(): number | null {
    return this.connectedAt;
  }
}

describe('MCP 连接器契约面（轮 26）', () => {
  let tmp: string;
  let store: McpConfigStore;
  let fake: FakeManager;
  let controller: McpController;

  beforeEach(() => {
    tmp = mkdtempSync(path.join(tmpdir(), 'codelens-mcp-view-'));
    store = new McpConfigStore(path.join(tmp, 'mcp-servers.json'));
    store.add({ id: 'srv', name: 'Srv', command: 'node', args: [], env: {} });
    fake = new FakeManager();
    controller = new McpController(store, fake as unknown as McpManagerService);
  });

  afterEach(() => {
    try {
      rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* 临时目录清理失败不影响用例结果 */
    }
  });

  it('PATCH enabled=false：调 manager.disconnect（契约：禁用 = 断开 + 摘工具）', () => {
    fake.connected.add('srv');
    const { res } = fakeRes();
    controller.patch(reqOf({ id: 'srv' }, { enabled: false }), res);
    expect(fake.disconnectCalls).toEqual(['srv']);
    expect(store.get('srv')?.enabled).toBe(false);
  });

  it('PATCH 其它字段：不误伤已连接会话（不调 disconnect）', () => {
    fake.connected.add('srv');
    const { res, captured } = fakeRes();
    controller.patch(reqOf({ id: 'srv' }, { name: 'Renamed' }), res);
    expect(fake.disconnectCalls).toEqual([]);
    expect(store.get('srv')?.name).toBe('Renamed');
    expect((captured.body?.server as Record<string, unknown>)?.status).toBe('connected');
  });

  it('connect 成功 → 持久化 enabled=true（重启 connectEnabled / 断线重连都看它）', async () => {
    expect(store.get('srv')?.enabled).toBe(false);
    const { res, captured } = fakeRes();
    await controller.connect(reqOf({ id: 'srv' }), res);
    expect(store.get('srv')?.enabled).toBe(true);
    expect((captured.body?.server as Record<string, unknown>)?.enabled).toBe(true);
  });

  it('connect 失败 → 抛 MCP_CONNECT_FAILED(502)，且不持久化 enabled', async () => {
    fake.connectResult = { status: 'failed', tools: [], error: 'spawn ENOENT' };
    const { res } = fakeRes();
    let thrown: unknown;
    try {
      await controller.connect(reqOf({ id: 'srv' }), res);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).code).toBe('MCP_CONNECT_FAILED');
    expect((thrown as AppError).status).toBe(502);
    expect(store.get('srv')?.enabled).toBe(false);
  });

  it('disconnect → 持久化 enabled=false（断开 = 停用）', async () => {
    store.patch('srv', { enabled: true });
    const { res } = fakeRes();
    await controller.disconnect(reqOf({ id: 'srv' }), res);
    expect(store.get('srv')?.enabled).toBe(false);
  });

  it('list 视图：lastError / connectedAt 来自 manager 真值（不恒 null / 不恒 Date.now()）', () => {
    fake.lastError = 'spawn ENOENT';
    fake.connectedAt = 1730000000123;
    const { res, captured } = fakeRes();
    controller.list(reqOf({}), res);
    const server = (captured.body?.servers as Array<Record<string, unknown>>)[0]!;
    expect(server.lastError).toBe('spawn ENOENT');
    expect(server.connectedAt).toBe(1730000000123);
  });

  describe('manager 真实现：statusOf 四态 + lastErrorOf + connectedAtOf', () => {
    it('disconnected → connecting → failed → disconnected（lastErrorOf 同步）', async () => {
      const manager = new McpManagerService(store, new ToolRegistry());
      try {
        store.add({ id: 'broken', name: 'Broken', command: 'definitely-not-a-real-binary-xyz-123', args: [], env: {} });
        expect(manager.statusOf('broken')).toBe('disconnected');
        expect(manager.lastErrorOf('broken')).toBeNull();
        const pending = manager.connect('broken');
        expect(manager.statusOf('broken')).toBe('connecting');
        const result = await pending;
        expect(result.status).toBe('failed');
        expect(manager.statusOf('broken')).toBe('failed');
        expect(manager.lastErrorOf('broken')).toBeTruthy();
        await manager.disconnect('broken');
        expect(manager.statusOf('broken')).toBe('disconnected');
        expect(manager.lastErrorOf('broken')).toBeNull();
      } finally {
        await manager.closeAll();
      }
    });

    it('成功连接：statusOf=connected，connectedAtOf 为稳定时间戳；PATCH enabled=false 真断开并摘工具', async () => {
      const registry = new ToolRegistry();
      const manager = new McpManagerService(store, registry);
      const ctl = new McpController(store, manager);
      try {
        store.add({ id: 'fake', name: 'Fake', command: process.execPath, args: [FIXTURE], env: {} });
        const result = await manager.connect('fake');
        expect(result.status).toBe('connected');
        expect(manager.statusOf('fake')).toBe('connected');
        const t1 = manager.connectedAtOf('fake');
        expect(typeof t1).toBe('number');
        expect(t1!).toBeGreaterThan(0);
        expect(manager.connectedAtOf('fake')).toBe(t1); // 稳定：不是每次调用都取「此刻」
        expect(registry.list({ source: 'mcp' }).length).toBeGreaterThan(0);

        const { res } = fakeRes();
        ctl.patch(reqOf({ id: 'fake' }, { enabled: false }), res);
        expect(manager.isConnected('fake')).toBe(false);
        expect(manager.statusOf('fake')).toBe('disconnected');
        expect(manager.connectedAtOf('fake')).toBeNull();
        expect(registry.list({ source: 'mcp' })).toHaveLength(0);
        expect(store.get('fake')?.enabled).toBe(false);
      } finally {
        await manager.closeAll();
      }
    });
  });
});
