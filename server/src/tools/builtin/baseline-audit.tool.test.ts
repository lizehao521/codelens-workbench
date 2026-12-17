/**
 * baseline-audit.tool — 片9 工具冒烟测试
 * 同时满足 tool-discipline 的「每个内置工具必须有测试引用」要求。
 */
import { describe, it, expect } from 'vitest';
import { baselineDriftCheckTool, baselineAuditLogTool } from './baseline-audit.tool.js';

describe('baseline-audit tools', () => {
  it('baselineDriftCheckTool 定义完整', () => {
    expect(baselineDriftCheckTool.name).toBe('baseline.drift_check');
    expect(baselineDriftCheckTool.wireName).toBe('baseline_drift_check');
    expect(baselineDriftCheckTool.category).toBe('compute');
    expect(baselineDriftCheckTool.handler).toBeTypeOf('function');
  });

  it('baselineAuditLogTool 定义完整', () => {
    expect(baselineAuditLogTool.name).toBe('baseline.audit_log');
    expect(baselineAuditLogTool.wireName).toBe('baseline_audit_log');
    expect(baselineAuditLogTool.category).toBe('compute');
    expect(baselineAuditLogTool.handler).toBeTypeOf('function');
  });

  it('baselineDriftCheckTool handler 可调用并返回结构化结果', async () => {
    const result = await baselineDriftCheckTool.handler({ threshold: 1 }, {
      sessionId: 's', toolCallId: 'c', callId: 'c', iteration: 0,
      sandboxRoot: '/nonexistent', signal: new AbortController().signal,
      reportProgress: () => {},
    } as any);
    // baseline.json 存在（真实仓库），但沙箱文件不存在 → 体检结果结构化返回
    expect(result.ok).toBe(true);
    expect(typeof result.summary).toBe('string');
  });

  it('baselineAuditLogTool 无审计日志 → ok=true + 空记录', async () => {
    const result = await baselineAuditLogTool.handler({}, {
      sessionId: 's', toolCallId: 'c', callId: 'c', iteration: 0,
      sandboxRoot: '/nonexistent', signal: new AbortController().signal,
      reportProgress: () => {},
    } as any);
    expect(result.ok).toBe(true);
    expect(result.summary).toContain('无重锚审计记录');
  });
});
