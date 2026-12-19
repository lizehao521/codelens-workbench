/**
 * baseline-audit.tool — 片9 工具冒烟测试
 * 同时满足 tool-discipline 的「每个内置工具必须有测试引用」要求。
 */
import { describe, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { readAuditLog } from '../../services/rsi/baseline-audit.js';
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

  it('baselineAuditLogTool 读真实审计日志 → ok=true 且结构化输出', async () => {
    const result = await baselineAuditLogTool.handler({}, {
      sessionId: 's', toolCallId: 'c', callId: 'c', iteration: 0,
      sandboxRoot: '/nonexistent', signal: new AbortController().signal,
      reportProgress: () => {},
    } as any);
    expect(result.ok).toBe(true);
    // 仓库已真实发生过重锚（审计日志非空），故不再断言「空记录」；
    // 两个分支都必须是结构化输出，避免把「读到但渲染失败」误判为无记录。
    expect(String(result.summary)).toMatch(/（无重锚审计记录）|最近 \d+ 条重锚审计:/);
  });

  it('空审计日志的口径由 readAuditLog 兜住：不存在的路径 → []', () => {
    // 工具空分支的成立前提就是这个函数对缺失文件返回 []；单独钉住它，
    // 免得测试自身的「空记录」断言绑死在仓库当前状态上。
    const missing = path.join(os.tmpdir(), `codelens-audit-missing-${process.pid}.jsonl`);
    expect(readAuditLog(missing)).toEqual([]);
  });
});
