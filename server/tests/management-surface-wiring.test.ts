/**
 * 判据 · 管理面接线闸（R17-C1）。
 *
 * 背景：D27 的管理面鉴权（`managementGuard`）实现质量很高，但「哪些路由挂了闸」只写在
 * `tests/management-guard.test.ts` 的 4 条静态断言里 —— `rsi-apply.routes.ts`（`git apply`
 * 改源码 + spawn 校验进程，全仓最直接的写面）**一条判据都没有**（实测 `tests/` 对
 * `apply-patch` / `RsiApplyController` 0 命中）：把 `pushGuard` 从两条 POST 上摘掉，
 * 全量 3719 个用例照绿。另一面：哪些端点**有意**不挂闸，只散落在 routines / proposals
 * 的路由注释里，没有一处可核对的清单。
 *
 * 本文件把两面钉成一张可核对的分类表：
 *   1. 路由目录里的每个文件必须被归到 MANAGEMENT_SURFACES 或 DATA_PLANE_BY_DESIGN 之一
 *      （新增路由文件不归类 → 红，强制做一次「它是不是管理面」的判断）；
 *   2. 6 个管理面文件必须 import 并**真正调用** `managementGuard`；
 *   3. `rsi-apply` 的 `pushGuard` 必须由 `managementGuard({ channelTokens: rsiPushChannelTokens() })`
 *      构造，且 `/apply-patch` 与 `/verify` 两条 POST 都挂在它后面；
 *   4. 数据面文件不得静默引入管理面闸（反代部署下会静默 403；改信任边界必须显式改分区表）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/management-surface-wiring.test.ts
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROUTES_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'routes');
const GUARD_IMPORT = 'middlewares/management-guard.js';

function routeFiles(): string[] {
  return readdirSync(ROUTES_DIR)
    .filter((f) => f.endsWith('.ts'))
    .sort();
}

function source(file: string): string {
  return readFileSync(join(ROUTES_DIR, file), 'utf8');
}

/** 已挂管理面的路由文件（D27 信任模型：改代码 / 起进程 / 动工作区 / 放行沙箱边界）。 */
const MANAGEMENT_SURFACES = [
  'checkpoints.routes.ts',
  'mcp.routes.ts',
  'plugins.routes.ts',
  'rsi-apply.routes.ts',
  'sandbox-grants.routes.ts',
  'sandbox-permissions.routes.ts',
];

/**
 * 有意不挂管理面的路由文件（数据面 / UI 设置面 / 纯读）。
 *
 * 口径来源：`routines.routes.ts:10-13`（能访问端口的人本来就能发起 run；反代部署下
 * 加闸会让设置页静默 403）与 `proposals.routes.ts:8-9`（信任边界同 /agent/stream）。
 * 这些端点在「可访问端口」这一层与 `/api/v1/agent/stream` 同级，不在 D27 的管理面清单内。
 */
const DATA_PLANE_BY_DESIGN = [
  'agent.routes.ts',
  'anchors.routes.ts',
  'artifacts.routes.ts',
  'capabilities.routes.ts',
  'health.routes.ts',
  'index.ts',
  'judge.routes.ts',
  'plan.routes.ts',
  'policy.routes.ts',
  'proactive.routes.ts',
  'proposals.routes.ts',
  'providers.routes.ts',
  'routines.routes.ts',
  'rsi-product.routes.ts',
  'rsi-proposals.routes.ts',
  'rsi-scheduler.routes.ts',
  'rsi.routes.ts',
  'runs.routes.ts',
  'sessions.routes.ts',
  'skills.routes.ts',
  'tools.routes.ts',
  'traces.routes.ts',
];

describe('R17-C1 管理面接线闸', () => {
  it('路由文件必须全部归类：management surface ∪ data plane = 全部 route 文件', () => {
    const all = routeFiles();
    const classified = [...MANAGEMENT_SURFACES, ...DATA_PLANE_BY_DESIGN].sort();
    // 无重复
    expect(new Set(classified).size).toBe(classified.length);
    // 不重不漏：新增路由文件必须先归到某一侧
    expect(all).toEqual(classified);
  });

  it('6 个管理面路由文件都必须 import 并真正调用 managementGuard', () => {
    for (const file of MANAGEMENT_SURFACES) {
      const text = source(file);
      expect(text, `${file} 必须导入管理面闸`).toContain(GUARD_IMPORT);
      expect(text, `${file} 必须真的调用 managementGuard(`).toMatch(/managementGuard\s*\(/);
    }
  });

  it('rsi-apply：pushGuard 由 channelTokens 构造，apply-patch / verify 都挂它', () => {
    const text = source('rsi-apply.routes.ts');
    expect(text).toContain('const pushGuard = managementGuard({ channelTokens: rsiPushChannelTokens() });');
    // 两条写面：改源码（git apply）与 spawn 校验 —— 少挂任一条、或换成裸 handler 都必须红
    expect(text).toMatch(/router\.post\(\s*'\/apply-patch'\s*,\s*pushGuard\s*,/);
    expect(text).toMatch(/router\.post\(\s*'\/verify'\s*,\s*pushGuard\s*,/);
  });

  it('数据面路由文件不得静默引入管理面闸（改信任边界必须先改分区表）', () => {
    const offenders = DATA_PLANE_BY_DESIGN.filter((file) => source(file).includes(GUARD_IMPORT));
    expect(offenders, `以下数据面路由文件引用了管理面闸（先确认信任边界再改分区表）：\n${offenders.join('\n')}`).toEqual([]);
  });
});
