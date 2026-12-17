/**
 * baseline-audit.tool.ts — 片9 尺子层工具：基线漂移体检 + 重锚审计查询。
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ToolDefinition } from '../../types/tool.js';
import {
  runBaselineDriftCheck,
  readAuditLog,
  type BaselineSnapshot,
  type DriftCheckResult,
  type ReanchorAudit,
} from '../../services/rsi/baseline-audit.js';

const SERVER = fileURLToPath(new URL('../../..', import.meta.url));
const WORK = path.resolve(SERVER, '..', '.self-upgrade');
const BASELINE_PATH = path.join(WORK, 'baseline.json');

function readBaseline(): BaselineSnapshot | null {
  if (!existsSync(BASELINE_PATH)) return null;
  try {
    return JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as BaselineSnapshot;
  } catch {
    return null;
  }
}

export const baselineDriftCheckTool: ToolDefinition = {
  name: 'baseline.drift_check',
  wireName: 'baseline_drift_check',
  displayName: '基线漂移体检',
  category: 'compute',
  description: '基线漂移体检：读真实文件 hash 与基线比对，偏差超阈值告警「需重锚」',
  inputSchema: {
    type: 'object',
    properties: {
      threshold: { type: 'number', description: '偏差文件数阈值（默认 3）' },
    },
    additionalProperties: false,
  },
  timeoutMs: 15000,
  risk: 'low',
  approvalMode: 'none',
  source: 'builtin',
  idempotent: true,
  maxResultChars: 4000,
  enabled: () => true,
  handler: async (args: Record<string, unknown>) => {
    const baseline = readBaseline();
    if (!baseline) {
      return { ok: false, summary: 'baseline.json 不存在或格式错误', error: { code: 'BASELINE_MISSING', kind: 'internal', message: 'baseline.json 不存在或格式错误' } };
    }
    const sandboxRoot = process.cwd();
    const threshold = typeof args.threshold === 'number' ? args.threshold : 3;
    const result: DriftCheckResult = runBaselineDriftCheck(baseline, sandboxRoot, threshold);
    const lines: string[] = [
      `体检时间: ${new Date(result.checkedAt).toISOString()}`,
      `检查文件数: ${result.filesChecked}`,
      `偏差文件数: ${result.report.driftCount}（阈值 ${result.report.threshold}）`,
      result.report.drifted ? '⚠️ 需重锚：偏差超阈值' : '✅ 基线稳定',
    ];
    if (result.report.mismatches.length > 0) {
      lines.push('', '偏差明细:');
      for (const m of result.report.mismatches.slice(0, 20)) {
        lines.push(`  ${m.file}: expected=${m.expected.slice(0, 12)}… actual=${m.actual.slice(0, 12)}…`);
      }
      if (result.report.mismatches.length > 20) {
        lines.push(`  …还有 ${result.report.mismatches.length - 20} 条`);
      }
    }
    return { ok: true, summary: lines.join('\n') };
  },
};

export const baselineAuditLogTool: ToolDefinition = {
  name: 'baseline.audit_log',
  wireName: 'baseline_audit_log',
  displayName: '重锚审计日志',
  category: 'compute',
  description: '重锚审计日志：查看基线重锚历史（谁、何时、幅度、是否异常）',
  inputSchema: {
    type: 'object',
    properties: {
      limit: { type: 'number', description: '返回条数（默认 10）' },
    },
    additionalProperties: false,
  },
  timeoutMs: 5000,
  risk: 'low',
  approvalMode: 'none',
  source: 'builtin',
  idempotent: true,
  maxResultChars: 4000,
  enabled: () => true,
  handler: async (args: Record<string, unknown>) => {
    const audits: ReanchorAudit[] = readAuditLog();
    const limit = typeof args.limit === 'number' ? args.limit : 10;
    const recent = audits.slice(-limit).reverse();
    if (recent.length === 0) {
      return { ok: true, summary: '（无重锚审计记录）' };
    }
    const lines: string[] = [`最近 ${recent.length} 条重锚审计:`];
    for (const a of recent) {
      lines.push(
        `  [${new Date(a.at).toISOString()}] actor=${a.actor}` +
        ` allowed: ${a.beforeSummary.allowedCount}→${a.afterSummary.allowedCount}` +
        ` protected: ${a.beforeSummary.protectedCount}→${a.afterSummary.protectedCount}` +
        ` hashΔ=${a.magnitude.hashDelta}` +
        `${a.anomaly ? ' ⚠️ ' + (a.anomalyReason ?? '') : ''}`,
      );
    }
    return { ok: true, summary: lines.join('\n') };
  },
};
