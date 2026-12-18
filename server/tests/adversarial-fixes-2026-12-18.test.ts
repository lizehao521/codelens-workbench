/** 2026-12-18 对抗式审查修复的回归用例（网关 / 判据隔离 / SSE 尾帧 / 限流取消）。 */

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runGateway, assessRisk } from '../src/services/tools/security-gateway.js';
import { exemptCategory } from '../src/services/tools/gateway-risk-policies.js';
import { rsiExecTool } from '../src/tools/builtin/rsi-exec.tool.js';
import { flushSseTail } from '../src/providers/sse-tail.js';
import { acquireRateLimitRace } from '../src/providers/rate-limit.js';
import { assertDeepBaseUrl, assertRunOwned, listRunsScoped } from '../src/controllers/judge-guards.js';
import { sha256Hex } from '../src/utils/hash.js';
import type { Request } from 'express';
import type { SessionRepository } from '../src/services/memory/session.repository.js';
import type { JudgeService } from '../src/services/judge/judge.service.js';
import type { UpstreamEvent } from '../src/types/index.js';

const dirs: string[] = [];
function tempSandbox(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'codelens-adv-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('gateway: exec 类工具不可免审批', () => {
  it('rsi.exec 被升级为需审批（node → two_step），且不可被豁免', () => {
    const sandboxRoot = tempSandbox();
    const out = runGateway(rsiExecTool, { command: 'node', args: ['-v'] }, { sandboxRoot });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.verdict.approvalMode).toBe('two_step');
    expect(exemptCategory('rsi.exec')).toBeNull();
    expect(assessRisk(rsiExecTool, { command: 'git', args: ['reset', '--hard'] }, { sandboxRoot }).approvalMode).toBe(
      'two_step',
    );
  });

  it('fs.write replace 已有文件 → hard；目标不存在 → soft', () => {
    const sandboxRoot = tempSandbox();
    mkdirSync(path.join(sandboxRoot, 'notes'), { recursive: true });
    writeFileSync(path.join(sandboxRoot, 'notes', 'a.txt'), 'old', 'utf8');
    const existing = assessRisk(
      { ...rsiExecTool, name: 'fs.write', category: 'file', inputSchema: { type: 'object', properties: {} } },
      { operation: 'replace', path: 'notes/a.txt' },
      { sandboxRoot },
    );
    expect(existing.approvalMode).toBe('hard');
    const missing = assessRisk(
      { ...rsiExecTool, name: 'fs.write', category: 'file', inputSchema: { type: 'object', properties: {} } },
      { operation: 'replace', path: 'notes/missing.txt' },
      { sandboxRoot },
    );
    expect(missing.approvalMode).toBe('soft');
  });
});

describe('judge-guards: 会话归属与 baseUrl 校验', () => {
  const TOKEN = 'device-token-test';
  const reqWith = (token: string): Request => ({ header: () => token }) as unknown as Request;
  const sessions = {
    get: () => ({ id: 's1', device_token_hash: sha256Hex(TOKEN) }),
    listIdsByDeviceTokenHash: () => ['s1'],
  } as unknown as SessionRepository;

  it('跨设备访问 run 所属会话被拒（403）', () => {
    expect(() => assertRunOwned(sessions, 's1', reqWith(TOKEN))).not.toThrow();
    expect(() => assertRunOwned(sessions, 's1', reqWith('other'))).toThrowError(
      expect.objectContaining({ code: 'SESSION_ACCESS_DENIED', status: 403 }),
    );
  });

  it('listRuns 未指定会话时限定本设备名下 sessionIds', () => {
    const listRuns = vi.fn().mockReturnValue([]);
    const judge = { repository: { listRuns } } as unknown as JudgeService;
    listRunsScoped(judge, sessions, reqWith(TOKEN), undefined, 20);
    expect(listRuns).toHaveBeenCalledWith({ sessionIds: new Set(['s1']), limit: 20 });
    expect(() => listRunsScoped(judge, sessions, reqWith('other'), 's1', 20)).toThrowError(
      expect.objectContaining({ code: 'SESSION_ACCESS_DENIED' }),
    );
  });

  it('客户端 baseUrl 非法时抛 400 JUDGE_DEEP_BAD_BASEURL', () => {
    expect(() => assertDeepBaseUrl('https://api.example.com/v1')).not.toThrow();
    expect(() => assertDeepBaseUrl('http://user:pass@host/v1')).toThrowError(
      expect.objectContaining({ code: 'JUDGE_DEEP_BAD_BASEURL', status: 400 }),
    );
  });
});

describe('SSE 尾帧与限流取消', () => {
  it('无尾随换行的残留帧仍被解析并产出事件', () => {
    const decoder = new TextDecoder();
    const handleData = (data: string): UpstreamEvent[] => [{ type: 'delta', text: data }];
    const emitToolCalls = function* (): Generator<UpstreamEvent> {};
    const gen = flushSseTail('data: {"n":1}', decoder, handleData, emitToolCalls, { promptTokens: 0, completionTokens: 0 }, 'stop');
    const events: UpstreamEvent[] = [];
    let step = gen.next();
    while (!step.done) {
      events.push(step.value);
      step = gen.next();
    }
    expect(step.value).toBe(false);
    expect(events).toEqual([{ type: 'delta', text: '{"n":1}' }]);
  });

  it('尾帧为 [DONE] 时产出 done 并返回 true', () => {
    const decoder = new TextDecoder();
    const emitToolCalls = function* (): Generator<UpstreamEvent> {};
    const gen = flushSseTail('data: [DONE]', decoder, () => [], emitToolCalls, { promptTokens: 1, completionTokens: 2 }, '');
    const events: UpstreamEvent[] = [];
    let step = gen.next();
    while (!step.done) {
      events.push(step.value);
      step = gen.next();
    }
    expect(step.value).toBe(true);
    expect(events).toEqual([{ type: 'done', finishReason: 'stop', usage: { promptTokens: 1, completionTokens: 2 } }]);
  });

  it('已取消信号立即返回 false，不阻塞在限流等待', async () => {
    const never = new Promise<never>(() => {});
    await expect(acquireRateLimitRace('https://example.com', AbortSignal.abort(), never)).resolves.toBe(false);
  });
});
