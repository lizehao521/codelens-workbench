/**
 * 判据（C1·Act）：本机可信模式只把「已过命令白名单 + 沙箱 cwd」的 exec 降到 soft，
 * 白名单外仍拒绝、开关关闭时仍 hard、two_step 不受影响。
 */
import { describe, expect, it } from 'vitest';
import { runGateway } from './security-gateway.js';
import type { ToolDefinition } from '../../types/tool.js';

const execDef = {
  name: 'sys.exec',
  wireName: 'sys_exec',
  displayName: '执行命令',
  category: 'compute',
  description: 'test fixture',
  inputSchema: {
    type: 'object',
    properties: {
      command: { type: 'string' },
      args: { type: 'array', items: { type: 'string' } },
      cwd: { type: 'string' },
    },
    required: ['command'],
    additionalProperties: false,
  },
  timeoutMs: 5_000,
  risk: 'high',
  approvalMode: 'hard',
  source: 'builtin',
  idempotent: false,
  maxResultChars: 2_000,
  enabled: () => true,
  handler: async () => ({ ok: true, summary: 'noop' }),
} as unknown as ToolDefinition;

const ctx = (autoApproveExec: boolean, autoApproveTwoStep = false) => ({ sandboxRoot: process.cwd(), autoApproveExec, autoApproveTwoStep });

describe('exec 免审批开关', () => {
  it('开关打开且命令在白名单内：从 hard 降到 soft（仍留原因）', () => {
    const out = runGateway(execDef, { command: 'git', args: ['status', '--short'] }, ctx(true));
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.verdict.approvalMode).toBe('soft');
    expect(out.verdict.reason).toContain('AGENT_AUTO_APPROVE_EXEC');
  });

  it('开关关闭：仍为 hard，逐次审批', () => {
    const out = runGateway(execDef, { command: 'git', args: ['status'] }, ctx(false));
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.verdict.approvalMode).toBe('hard');
  });

  it('node 的两步确认：只有 two_step 开关也打开才降为 soft', () => {
    const stillTwo = runGateway(execDef, { command: 'node', args: ['build.mjs'] }, ctx(true));
    expect(stillTwo.ok).toBe(true);
    if (!stillTwo.ok) return;
    expect(stillTwo.verdict.approvalMode).toBe('two_step');
    const relaxed = runGateway(execDef, { command: 'node', args: ['build.mjs'] }, ctx(true, true));
    expect(relaxed.ok).toBe(true);
    if (!relaxed.ok) return;
    expect(relaxed.verdict.approvalMode).toBe('soft');
  });

  it('白名单外的命令：即便开关打开也直接拒绝，不靠审批兜底', () => {
    const out = runGateway(execDef, { command: 'echo', args: ['ok'] }, ctx(true));
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.code).toBe('SECURITY_DENIED');
  });
});
