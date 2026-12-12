// BUG-1 / BUG-3 回归：MCP env 键名拒密加固
// 拒密规则是「写什么」的最后防线（managementGuard 管「谁能写」，两者正交）。
// 从 mcp-connector.test.ts 独立出来，避免存量大文件行数越棘轮闸。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Request, Response } from 'express';
import { McpController } from '../src/controllers/mcp.controller.js';
import { McpConfigStore } from '../src/services/mcp/mcp-config.store.js';
import { McpManagerService } from '../src/services/mcp/mcp-manager.service.js';
import { ToolRegistry } from '../src/services/tools/registry.service.js';
import { CreateMcpServerSchema } from '../src/validators/mcp.schema.js';
import { AppError } from '../src/utils/errors.js';

describe('MCP env 键名拒密（BUG-1/BUG-3）', () => {
  it('无分隔符敏感键命中即拒：SECRETKEY/mytoken/GH_TOKEN123/COOKIEVAL', () => {
    for (const key of ['SECRETKEY', 'mytoken', 'GH_TOKEN123', 'COOKIEVAL']) {
      const parsed = CreateMcpServerSchema.safeParse({
        name: 'Bad', command: 'node', args: [], env: { [key]: 'x' },
      });
      expect(parsed.success, key).toBe(false);
    }
  });

  it('无害键放行：TOKENIZERS_PARALLELISM / LANG（不被 token 子串误杀）', () => {
    for (const key of ['TOKENIZERS_PARALLELISM', 'LANG']) {
      const parsed = CreateMcpServerSchema.safeParse({
        name: 'Ok', command: 'node', args: [], env: { [key]: 'C' },
      });
      expect(parsed.success, key).toBe(true);
    }
  });

  let tmp: string;
  let store: McpConfigStore;
  let manager: McpManagerService;
  beforeEach(() => {
    tmp = mkdtempSync(path.join(tmpdir(), 'codelens-mcp-env-'));
    store = new McpConfigStore(path.join(tmp, 'mcp-servers.json'));
    manager = new McpManagerService(store, new ToolRegistry());
  });
  afterEach(async () => {
    await manager.closeAll();
    try { rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  it('控制器 create：敏感 env 键被拒（VALIDATION_ERROR/400，密钥不落盘）', () => {
    const controller = new McpController(store, manager);
    const res = { status() { return this }, json() {} } as unknown as Response;
    let thrown: unknown;
    try {
      controller.create(
        { body: { name: 'E2E Fake', command: 'C:/node.exe', args: [], env: { SECRET_KEY: 'x' } } } as Request,
        res,
      );
    } catch (err) { thrown = err; }
    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).code).toBe('VALIDATION_ERROR');
    expect((thrown as AppError).status).toBe(400);
  });
});
