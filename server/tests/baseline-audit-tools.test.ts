/**
 * 片9 工具引用注册——满足 tool-discipline 闸2「每个内置工具必须有测试引用」。
 * 引用 baseline.drift_check / baseline.audit_log 的 name/wireName/导出符号。
 */
import { describe, it, expect } from 'vitest';
import { baselineDriftCheckTool, baselineAuditLogTool } from '../src/tools/builtin/baseline-audit.tool.js';

describe('baseline-audit tools 引用注册', () => {
  it('baseline.drift_check / baseline_drift_check / baselineDriftCheckTool 已注册且定义完整', () => {
    expect(baselineDriftCheckTool.name).toBe('baseline.drift_check');
    expect(baselineDriftCheckTool.wireName).toBe('baseline_drift_check');
    expect(baselineDriftCheckTool.handler).toBeTypeOf('function');
  });

  it('baseline.audit_log / baseline_audit_log / baselineAuditLogTool 已注册且定义完整', () => {
    expect(baselineAuditLogTool.name).toBe('baseline.audit_log');
    expect(baselineAuditLogTool.wireName).toBe('baseline_audit_log');
    expect(baselineAuditLogTool.handler).toBeTypeOf('function');
  });
});
