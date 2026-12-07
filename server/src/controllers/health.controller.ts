/** Health controller: process + db + mcp + sandbox status (spec 5 / §3.3.1). */

import type { Request, Response } from 'express';
import { existsSync, statSync } from 'node:fs';
import type { Db } from '../repositories/db.js';
import { EXPECTED_TABLE_COUNT } from '../repositories/schema.js';
import { APP_VERSION } from '../config/version.js';
import { probeSandboxWritable } from '../utils/sandbox-probe.js';
import type { McpManagerService } from '../services/mcp/mcp-manager.service.js';
import { getGitCommit, getBuildHash } from '../utils/build-info.js';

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
  ) {}

  check(_req: Request, res: Response): void {
    let dbOk = false;
    let sizeBytes = 0;
    let tableCount = 0;
    let degraded = false;
    let walSizeBytes = 0;
    try {
      const tables = this.db.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
      );
      tableCount = tables?.n ?? 0;
      // AUDIT-026: assert the real schema is present, not a stale magic number.
      dbOk = tableCount >= EXPECTED_TABLE_COUNT;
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
    // A configured-but-unwritable sandbox is a real degradation; an unconfigured
    // one is a deployment choice and is not penalised here.
    const status = degraded || !dbOk || (sandboxConfigured && !sandboxWritable) ? 'degraded' : 'ok';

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
      db: {
        ok: dbOk,
        walSizeBytes,
        tables: tableCount,
        expectedTables: EXPECTED_TABLE_COUNT,
        actualTables: tableCount,
        tableDelta: tableCount - EXPECTED_TABLE_COUNT,
        sizeBytes,
      },
      sandbox: {
        rootConfigured: sandboxConfigured,
        writable: sandboxWritable,
      },
      mcp: { connected: mcpHealth.healthy, configured: mcpHealth.servers },
    });
  }

  private getToolCount(): number {
    // Import dynamically to avoid circular dependency
    return 0; // Will be injected via runtime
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