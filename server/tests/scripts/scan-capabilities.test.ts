/**
 * 能力账本判据（R21-C1 / R21-C2 · v4 D-04 / D-05）
 *
 * 诊断（轮 21 · 方向一「以逻辑审质量」→ 质量空转）：
 *   v4 开工第 1 步要求读 `CAPABILITY-LEDGER.md`，仓库里**没有这个文件**；
 *   「已写未接线 / 仅库内 / 零使用」只能靠肉眼 grep，没有可复跑的机器读数。
 *
 * 本判据做三件事：
 *   1) 真的 spawn `scripts/review/scan-capabilities.mjs --selfcheck / --json`，
 *      断言扫描面非空且读数自洽（注册表 / 路由挂载 / 接线巡检）；
 *   2) 账本 `CAPABILITY-LEDGER.md` 存在、含 v4 表头与四档状态、且经
 *      `package.json` 的 `ledger:scan` 入口可达（没有入口 = 没开发）；
 *   3) 废弃单（R21-C2）：仅库内且被已接线 sweeper 覆盖的 `stale-run-reaper`
 *      已删除，扫描器接线巡检不再把它列为仅库内。
 */
import { describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 2026-12-25（P0-0 处置：资源前置，非断言放宽）：本文件每个用例都 spawn 一次
// scripts/review/scan-capabilities.mjs（扫描 ~470 源文件 / 1100+ 导出）。
// 空载单次约 13s；`test:unit` 用 --maxWorkers=4 时 CPU 争用实测 35–70s，
// 会撞 --testTimeout=30000 而红。断言一字未改，只把墙钟预算提到 180s，
// 避免「机器慢 = 用例红」的假信号（判据仍是同一份扫描读数）。
vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });


const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const scanner = path.join(repoRoot, 'scripts', 'review', 'scan-capabilities.mjs');

const runScanner = (args: string[]) =>
  spawnSync(process.execPath, [scanner, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 60_000,
  });

describe('R21-C1 · 能力扫描器（账本取证工具）', () => {
  it('--selfcheck 退出 0 且输出自证 PASS 行', () => {
    const r = runScanner(['--selfcheck']);
    expect(r.status, `stderr: ${r.stderr}\nstdout: ${r.stdout}`).toBe(0);
    expect(r.stdout).toContain('[PASS] 能力扫描器自证');
  });

  it('--json 读数自洽：注册表非空 / 无未注册工具 / 路由全挂载 / 巡检面非空', () => {
    const r = runScanner(['--json']);
    expect(r.status, `stderr: ${r.stderr}`).toBe(0);
    const data = JSON.parse(r.stdout) as {
      tools: { registeredCount: number; unregisteredDefs: unknown[]; defs: Array<{ name: string | null; wireName: string | null }> };
      routes: { routeFileCount: number; mountedCount: number };
      wiring: { targetCount: number; testOnly: string[]; zeroRef: string[] };
    };
    expect(data.tools.registeredCount).toBeGreaterThan(0);
    expect(data.tools.unregisteredDefs).toEqual([]);
    // 每个已注册工具都必须能读出 name + wireName（解析口径失效 = 账本数字不可信）
    expect(data.tools.defs.every((d) => typeof d.name === 'string' && typeof d.wireName === 'string')).toBe(true);
    expect(data.routes.routeFileCount).toBeGreaterThan(0);
    expect(data.routes.mountedCount).toBe(data.routes.routeFileCount);
    expect(data.wiring.targetCount).toBeGreaterThan(0);
  });
});

describe('R21-C1 · 能力账本（CAPABILITY-LEDGER.md）', () => {
  it('账本存在且含 v4 表头、四档状态与扫描器引用', () => {
    const ledger = readFileSync(path.join(repoRoot, 'CAPABILITY-LEDGER.md'), 'utf8');
    expect(ledger).toContain('| 能力 | 入口 | 调用方 | 自用证据 | 最近使用 | 30 天调用次数 | 替代成本 | 状态 |'); // R58-e8：账本已升八列（§8.1），断言随事实收紧
    for (const status of ['自用中', '已写未接线', '仅库内', '废弃']) {
      expect(ledger).toContain(status);
    }
    expect(ledger).toContain('scan-capabilities.mjs');
  });

  it('账本经 package.json 入口可达（ledger:scan）', () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.['ledger:scan']).toContain('scan-capabilities.mjs');
  });
});

describe('R21-C2 · 废弃仅库内重复实现（stale-run-reaper）', () => {
  it('死模块与其专属测试已删除', () => {
    expect(existsSync(path.join(repoRoot, 'server/src/services/agent/stale-run-reaper.ts'))).toBe(false);
    expect(existsSync(path.join(repoRoot, 'server/src/services/agent/stale-run-reaper.test.ts'))).toBe(false);
  });

  it('扫描器接线巡检不再把它列为仅库内', () => {
    const r = runScanner(['--json']);
    expect(r.status, `stderr: ${r.stderr}`).toBe(0);
    const data = JSON.parse(r.stdout) as { wiring: { testOnly: string[] } };
    expect(data.wiring.testOnly).not.toContain('server/src/services/agent/stale-run-reaper.ts');
  });
});

describe('R22-C3 · HTTP 端点 client 消费方巡检（补轮 21 口径局限）', () => {
  it('--json 含 apiConsumers 读数（端点数 / 已引用数 / 未引用清单）', () => {
    const r = runScanner(['--json']);
    expect(r.status, `stderr: ${r.stderr}`).toBe(0);
    const data = JSON.parse(r.stdout) as {
      apiConsumers: {
        endpointCount: number;
        referencedCount: number;
        unreferenced: Array<{ method: string; path: string }>;
      };
    };
    expect(data.apiConsumers.endpointCount).toBeGreaterThan(0);
    expect(data.apiConsumers.referencedCount).toBeGreaterThan(0);
    expect(Array.isArray(data.apiConsumers.unreferenced)).toBe(true);
  });

  it('批次 2.3 裁撤的 anchors / artifacts / checkpoints pin 端点不再产出', () => {
    const r = runScanner(['--json']);
    expect(r.status, `stderr: ${r.stderr}`).toBe(0);
    const data = JSON.parse(r.stdout) as {
      apiConsumers: {
        endpoints: Array<{ method: string; path: string }>;
        unreferenced: Array<{ method: string; path: string }>;
      };
    };
    // 正向锚：合并清单非空（扫描器失效返回空数组时 not.toContain 不得恒真）
    const all = [
      ...data.apiConsumers.endpoints.map((e) => `${e.method} ${e.path}`),
      ...data.apiConsumers.unreferenced.map((e) => `${e.method} ${e.path}`),
    ];
    expect(all.length).toBeGreaterThan(0);
    // 批次 2.3 裁决裁撤：anchors 3 + artifacts 2 + checkpoints pin 1，端点本身已不存在，
    // 既不在 endpoints 也不在 unreferenced（不是为洗绿而摘掉）。
    for (const retired of [
      'GET /api/v1/anchors',
      'GET /api/v1/anchors/:slug',
      'DELETE /api/v1/anchors/session/:sessionId',
      'GET /api/v1/sessions/:sessionId/artifacts',
      'GET /api/v1/sessions/:sessionId/artifacts/:id',
      'POST /api/v1/checkpoints/:id/pin',
    ]) {
      expect(all, `已裁撤端点不得再产出：${retired}`).not.toContain(retired);
    }
  });

  it('client 已消费的端点被标为已引用（rsi product coverage）', () => {
    const r = runScanner(['--json']);
    const data = JSON.parse(r.stdout) as {
      apiConsumers: {
        endpoints: Array<{ method: string; path: string; clientFiles: string[] }>;
      };
    };
    const coverage = data.apiConsumers.endpoints.find(
      (e) => e.method === 'GET' && e.path === '/api/v1/rsi/product/coverage',
    );
    expect(coverage, '找得到 GET /api/v1/rsi/product/coverage').toBeTruthy();
    expect(coverage!.clientFiles.some((f) => f.includes('api-rsi-product.ts'))).toBe(true);
  });
});

describe('R23-C4 · 死导出巡检（导出级「已写未接线」）', () => {
  it('--json 含 deadExports 读数（扫描导出数 / dead 清单格式）', () => {
    const r = runScanner(['--json']);
    expect(r.status, `stderr: ${r.stderr}`).toBe(0);
    const data = JSON.parse(r.stdout) as { deadExports: { scannedExports: number; dead: string[] } };
    expect(data.deadExports.scannedExports).toBeGreaterThan(0);
    expect(Array.isArray(data.deadExports.dead)).toBe(true);
    expect(data.deadExports.dead.every((d) => d.includes(' :: '))).toBe(true);
  });

  it('已接线导出不在死清单（反例：assessFalseGreen 被 patch-false-green 生产引用）', () => {
    const r = runScanner(['--json']);
    const data = JSON.parse(r.stdout) as { deadExports: { dead: string[] } };
    expect(data.deadExports.dead.some((d) => d.endsWith(' :: assessFalseGreen'))).toBe(false);
  });

  it('protected 文件里的死导出如实列出（不可改 → 登记，不得漏报）', () => {
    const r = runScanner(['--json']);
    const data = JSON.parse(r.stdout) as { deadExports: { dead: string[] } };
    // 标识符在测试里拼接：避免测试文本自己引用死导出，把它「引用活」→ 断言自我推翻
    const name = ['writeAudit', 'Log'].join('');
    expect(data.deadExports.dead).toContain(`server/src/services/rsi/baseline-audit.ts :: ${name}`);
  });
});

describe('R24-C15 · 死导出巡检口径（注释自指不算引用）', () => {
  it('--selfcheck 含「注释自指」口径自证项（合成夹具：注释提到导出名不算被引用）', () => {
    const r = runScanner(['--selfcheck']);
    expect(r.status, `stderr: ${r.stderr}\nstdout: ${r.stdout}`).toBe(0);
    expect(r.stdout).toContain('注释自指');
  });

  it('清理后死导出只剩 protected 3 项（非 protected 死导出 = 0）', () => {
    const r = runScanner(['--json']);
    expect(r.status, `stderr: ${r.stderr}`).toBe(0);
    const data = JSON.parse(r.stdout) as { deadExports: { dead: string[] } };
    // 名字运行时拼接：测试文本不得出现完整导出名（否则被巡检当作测试消费 → 死导出「假活」）
    const protectedOnly = [
      `server/src/services/rsi/baseline-audit.ts :: ${['writeAudit', 'Log'].join('')}`,
      `server/src/services/rsi/cross-generation-adversarial.ts :: ${['RISK_LEVEL_', 'JUSTIFICATION'].join('')}`,
      `server/src/services/rsi/generation-diff.build.ts :: ${['SHELL_WRITE_', 'COMMANDS'].join('')}`,
    ];
    expect([...data.deadExports.dead].sort()).toEqual([...protectedOnly].sort());
  });
});

describe('R28-C8 · apiConsumers 口径收窄（BASE 前缀分离 / health 真实挂载根）', () => {
  type ApiData = {
    apiConsumers: {
      endpointCount: number;
      referencedCount: number;
      endpoints: Array<{ method: string; path: string; clientFiles: string[] }>;
      unreferenced: Array<{ method: string; path: string }>;
    };
  };
  const loadApi = (): ApiData => {
    const r = runScanner(['--json']);
    expect(r.status, `stderr: ${r.stderr}`).toBe(0);
    return JSON.parse(r.stdout) as ApiData;
  };

  it('client 把 BASE=/api/v1 与 path 分开写（get(\'/mcp/servers\') / `${BASE}/runs/...`）→ 不再误判未引用', () => {
    const data = loadApi();
    const mcp = data.apiConsumers.endpoints.find((e) => e.method === 'GET' && e.path === '/api/v1/mcp/servers');
    expect(mcp, '找得到 GET /api/v1/mcp/servers').toBeTruthy();
    expect(mcp!.clientFiles.some((f) => f.includes('api-mcp.ts'))).toBe(true);
    expect(data.apiConsumers.unreferenced.some((e) => e.path === '/api/v1/mcp/servers')).toBe(false);

    const resume = data.apiConsumers.endpoints.find((e) => e.method === 'POST' && e.path === '/api/v1/runs/:runId/resume');
    expect(resume, '找得到 POST /api/v1/runs/:runId/resume').toBeTruthy();
    expect(resume!.clientFiles.some((f) => f.includes('api-observability.ts'))).toBe(true);
  });

  it('health 按真实挂载根（app.use(createHealthRoutes) 挂根）：/api/health 已引用、不再产出 /api/v1/health 假端点', () => {
    const data = loadApi();
    const all = [
      ...data.apiConsumers.endpoints.map((e) => `${e.method} ${e.path}`),
      ...data.apiConsumers.unreferenced.map((e) => `${e.method} ${e.path}`),
    ];
    expect(all).not.toContain('GET /api/v1/health');
    expect(all).not.toContain('GET /api/v1/api/health');
    const health = data.apiConsumers.endpoints.find((e) => e.method === 'GET' && e.path === '/api/health');
    expect(health, '找得到 GET /api/health').toBeTruthy();
    expect(health!.clientFiles.some((f) => f.includes('api-providers.ts'))).toBe(true);
  });

  it('未引用清单仍然诚实：anchors / artifacts / checkpoints pin 已撤、plugins 已撤，未引用清单仍含真实未引用端点', () => {
    const data = loadApi();
    const keys = data.apiConsumers.unreferenced.map((e) => `${e.method} ${e.path}`);
    // 批次 2.1：服务端 /plugins API 已裁撤（plugins.routes 已删除），扫描器不再产出这 5 个端点：
    // 批次 2.3：anchors 3 + artifacts 2 + checkpoints pin 1 已裁撤，扫描器不再产出这 6 个端点。
    // 既不在 endpoints 也不在 unreferenced —— 不是为洗绿而摘掉，是端点本身不存在了。
    const all = [
      ...data.apiConsumers.endpoints.map((e) => `${e.method} ${e.path}`),
      ...keys,
    ];
    expect(all.length).toBeGreaterThan(0);
    expect(all).not.toContain('GET /api/v1/plugins');
    expect(all).not.toContain('POST /api/v1/plugins');
    expect(all).not.toContain('POST /api/v1/plugins/import');
    expect(all).not.toContain('DELETE /api/v1/plugins/:id');
    expect(all).not.toContain('PATCH /api/v1/plugins/:id/toggle');
    expect(all).not.toContain('GET /api/v1/anchors');
    expect(all).not.toContain('GET /api/v1/anchors/:slug');
    expect(all).not.toContain('DELETE /api/v1/anchors/session/:sessionId');
    expect(all).not.toContain('GET /api/v1/sessions/:sessionId/artifacts');
    expect(all).not.toContain('GET /api/v1/sessions/:sessionId/artifacts/:id');
    expect(all).not.toContain('POST /api/v1/checkpoints/:id/pin');
    // 诚实性正向锚：未引用清单不能被洗空后让上面的 not.toContain 恒真。
    expect(keys).toContain('GET /api/v1/runs');
    expect(keys).toContain('GET /api/v1/rsi/contract');
  });
});
