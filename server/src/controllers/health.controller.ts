/**
 * Health controller: process + db + mcp + sandbox status (spec 5 / §3.3.1).
 *
 * 批次 2.4（可观测性）：响应顶层新增 `http` 字段（5xx 指标 + 事件循环延迟摘要）：
 *   total / errors5xx / errors4xx / rate5xx(=errors5xx/total，total=0 时为 0) / maxDurationMs
 *   / eventLoopDelayMs{meanMs,p99Ms,maxMs}。全部为有限非负数；读数故障时兜底全 0。
 *   注意：`status` 仍只由 db/sandbox/fatals 决定，**不**因 5xx 指标而降级（避免自激抖动）。
 */

import type { Request, Response } from 'express';
import { existsSync, statSync } from 'node:fs';
import type { Db } from '../repositories/db.js';
import { EXPECTED_TABLE_COUNT } from '../repositories/schema.js';
import { REQUIRED_TABLES, REQUIRED_TABLES_MATCH_EXPECTED } from '../repositories/schema-tables.js';
import { APP_VERSION } from '../config/version.js';
import { probeSandboxWritable } from '../utils/sandbox-probe.js';
import { getFatalStats } from '../utils/fatal-stats.js';
import { getHttpMetrics } from '../utils/http-metrics.js';
import type { McpManagerService } from '../services/mcp/mcp-manager.service.js';
import { getGitCommit, getBuildHash } from '../utils/build-info.js';

import type { HttpMetrics } from '../utils/http-metrics.js';

/** 健康面暴露的 http 指标块读数兜底（批次 2.4）：每次返回新对象，避免共享对象被调用方改写。 */
function zeroHttpMetrics(): HttpMetrics {
  return {
    total: 0,
    errors5xx: 0,
    errors4xx: 0,
    rate5xx: 0,
    maxDurationMs: 0,
    eventLoopDelayMs: { meanMs: 0, p99Ms: 0, maxMs: 0 },
  };
}

function finiteNonNegative(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

export class HealthController {
  constructor(
    private readonly db: Db,
    private readonly mcp: McpManagerService,
    private readonly sandboxRoot: string,
    /**
     * Resolved SQLite file path (config.agentDbPath). The size probe used to
     * re-read `process.env.AGENT_DB_PATH`, which is empty on desktop/custom
     * deployments — so it always reported 0 (AUDIT-026). We now take the path
     * the app actually opened.
     */
    private readonly dbPath: string,
    /** 真实工具数来源：由 runtime 注入 registry 计数，避免健康面写死 0/19。 */
    private readonly toolCountSource: () => number = () => 0,
  ) {}

  check(_req: Request, res: Response): void {
    let dbOk = false;
    let sizeBytes = 0;
    let tableCount = 0;
    let degraded = false;
    let walSizeBytes = 0;
    let missingTables: readonly string[] = [];
    try {
      const tables = this.db.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
      );
      tableCount = tables?.n ?? 0;
      // AUDIT-026 + NEW15 P-10：数量只是结构代理（旧库「缺 1 张、多 1 张」照样等号成立），
      // 真正的判据是**必需表逐个存在**——名单从 SCHEMA_SQL 提取，单一事实来源。
      const present = new Set(
        this.db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map((row) => row.name),
      );
      missingTables = REQUIRED_TABLES.filter((name) => !present.has(name));
      // fail-closed：若 DDL 解析与 EXPECTED_TABLE_COUNT 对不上（写法漂移/少解析），
      // 宁可让健康面变红，也不要「名单为空 → 永远 ok」的静默通过。
      dbOk = REQUIRED_TABLES_MATCH_EXPECTED && missingTables.length === 0 && tableCount >= EXPECTED_TABLE_COUNT;
      sizeBytes = this.dbSizeBytes();
      walSizeBytes = this.walSizeBytes();
    } catch {
      dbOk = false;
      degraded = true;
    }
    // A read-only sandbox mount passes existsSync + isDirectory but silently
    // drops every tool result. "Writable" must be proven by an actual write.
    const sandboxWritable = probeSandboxWritable(this.sandboxRoot);
    const sandboxConfigured = this.sandboxRoot.length > 0;
    const mcpHealth = this.mcp.health();
    // 「不退出」的全局兜底会把带毒进程留在运行态：这里把致命错误读数抬到健康面，
    // 只要发生过一次就降级为 degraded——否则 /api/health 会一直报 ok（见 utils/fatal-stats.ts）。
    const fatals = getFatalStats();
    const http = this.httpMetrics();
    // A configured-but-unwritable sandbox is a real degradation; an unconfigured
    // one is a deployment choice and is not penalised here.
    // 注意：http 指标只做观测，不参与 status 判定（5xx 占比升高不自动降级健康面）。
    const status =
      degraded || !dbOk || (sandboxConfigured && !sandboxWritable) || fatals.total > 0
        ? 'degraded'
        : 'ok';

    // Get tool count from registry
    const toolCount = this.getToolCount();

    res.json({
      status,
      version: APP_VERSION,
      gitCommit: getGitCommit(),
      buildHash: getBuildHash(),
      toolCount,
      pid: process.pid,
      uptimeMs: Math.round(process.uptime() * 1000),
      fatals,
      http,
      db: {
        ok: dbOk,
        walSizeBytes,
        tables: tableCount,
        expectedTables: EXPECTED_TABLE_COUNT,
        actualTables: tableCount,
        tableDelta: tableCount - EXPECTED_TABLE_COUNT,
        // 空数组 = 必需表齐全；非空时逐名列出缺哪张（不要只给一个数）。
        missingTables,
        sizeBytes,
      },
      sandbox: {
        rootConfigured: sandboxConfigured,
        writable: sandboxWritable,
      },
      mcp: { connected: mcpHealth.healthy, configured: mcpHealth.servers },
    });
  }

  /** 批次 2.4：HTTP 指标读数；任何异常/非有限值都兜底为 0，绝不拖垮健康面。 */
  private httpMetrics(): HttpMetrics {
    try {
      const m = getHttpMetrics();
      const d = m.eventLoopDelayMs;
      return {
        total: finiteNonNegative(m.total),
        errors5xx: finiteNonNegative(m.errors5xx),
        errors4xx: finiteNonNegative(m.errors4xx),
        rate5xx: finiteNonNegative(m.rate5xx),
        maxDurationMs: finiteNonNegative(m.maxDurationMs),
        eventLoopDelayMs: {
          meanMs: finiteNonNegative(d?.meanMs),
          p99Ms: finiteNonNegative(d?.p99Ms),
          maxMs: finiteNonNegative(d?.maxMs),
        },
      };
    } catch {
      return zeroHttpMetrics();
    }
  }

  private getToolCount(): number {
    try {
      const count = this.toolCountSource();
      return Number.isFinite(count) && count >= 0 ? Math.trunc(count) : 0;
    } catch {
      return 0;
    }
  }

  private dbSizeBytes(): number {
    try {
      if (!this.dbPath || !existsSync(this.dbPath)) return 0;
      return statSync(this.dbPath).size;
    } catch {
      return 0;
    }
  }

  private walSizeBytes(): number {
    try {
      if (!this.dbPath || !existsSync(this.dbPath)) return 0;
      const walPath = `${this.dbPath}-wal`;
      if (!existsSync(walPath)) return 0;
      return statSync(walPath).size;
    } catch {
      return 0;
    }
  }
}