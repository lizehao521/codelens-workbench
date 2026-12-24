/**
 * post-sync-verify 工具 handler 行为测试（轮 6 · R6-C1 · 空转#1）。
 *
 * 空转#1：handler 是组件唯一对外可观察面，但 7 个既有测试文件全绕过它（0 覆盖）。
 * 本文件直接调用 postSyncVerifyTool.handler(args, ctx)，注入 mock VerifyService，
 * 锁死 6 条行为判据：
 *   ① 未装配服务 → LLM_UNAVAILABLE
 *   ② jail.ok=false → TOOL_SECURITY_DENIED（且不触达服务）
 *   ③ 非法 range 静默回退 '全部'（service 收到 range='全部'）
 *   ④ ERROR_MAP 7 前缀逐个命中映射（code/kind/retryable）
 *   ⑤ 非 AppError → TOOL_INTERNAL 且 message 截断 ≤200
 *   ⑥ 正例 data.completedCount / trackingCount 投影正确
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { postSyncVerifyTool, setPostSyncVerifyService } from '../src/tools/builtin/post-sync-verify.tool.js';
import type { VerifyService } from '../src/services/post-sync-verify/verify.service.js';
import type { VerifyRequest, VerifyResult, VerificationRecord, TrackingItem } from '../src/services/post-sync-verify/types.js';

let sandboxRoot: string;

function ctx() {
  return {
    sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1,
    sandboxRoot, signal: new AbortController().signal, reportProgress: () => {},
  };
}

function emptyResult(req: VerifyRequest): VerifyResult {
  return { verifyId: 'vid-1', verifiedAt: '2026-12-22T00:00:00.000Z', range: req.range, completedRecords: [], trackingRecords: [], document: 'DOC' };
}

/** 构造 mock VerifyService（只实现 handler 会消费的表面）。 */
function fakeService(verify: (req: VerifyRequest) => Promise<VerifyResult>): VerifyService {
  return { verify, defaultReportPath: 'default-report.md' } as unknown as VerifyService;
}

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-handler-'));
});

afterEach(() => {
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R6-C1 handler 行为分支', () => {
  it('① 未装配服务 → LLM_UNAVAILABLE（upstream，不可重试）', async () => {
    // 本用例必须排在最前：此时模块级 verifyService 尚未被本文件装配
    const outcome = await postSyncVerifyTool.handler({}, ctx());
    expect(outcome.ok).toBe(false);
    expect(outcome.error?.code).toBe('LLM_UNAVAILABLE');
    expect(outcome.error?.kind).toBe('upstream');
    expect(outcome.error?.retryable).toBe(false);
  });

  it('② 路径逃逸 → TOOL_SECURITY_DENIED 且不触达 VerifyService', async () => {
    let called = false;
    setPostSyncVerifyService(fakeService(async (req) => {
      called = true;
      return emptyResult(req);
    }));
    const outcome = await postSyncVerifyTool.handler({ reportPath: '../etc/passwd' }, ctx());
    expect(outcome.ok).toBe(false);
    expect(outcome.error?.code).toBe('TOOL_SECURITY_DENIED');
    expect(outcome.error?.kind).toBe('security');
    expect(called).toBe(false);
  });

  it('③ 非法 range 静默回退 全部：service 收到 range=全部', async () => {
    writeFileSync(path.join(sandboxRoot, 'ok.md'), '# ok', 'utf-8');
    let seen: VerifyRequest | undefined;
    setPostSyncVerifyService(fakeService(async (req) => {
      seen = req;
      return emptyResult(req);
    }));
    const outcome = await postSyncVerifyTool.handler({ reportPath: 'ok.md', range: '非法值' }, ctx());
    expect(outcome.ok).toBe(true);
    expect(seen?.range).toBe('全部');
  });

  it('④ ERROR_MAP 7 前缀逐个命中，code / kind / retryable 映射正确', async () => {
    writeFileSync(path.join(sandboxRoot, 'ok.md'), '# ok', 'utf-8');
    const table: Array<[string, string, boolean]> = [
      ['TOOL_INVALID_ARGS', 'invalid_args', false],
      ['TOOL_SECURITY_DENIED', 'security', false],
      ['LLM_UNAVAILABLE', 'upstream', false],
      ['TOOL_TIMEOUT', 'timeout', true],
      ['REPORT_NOT_FOUND', 'not_found', false],
      ['REPORT_PARSE_FAILED', 'invalid_args', false],
      ['VERIFY_TIMEOUT', 'timeout', true],
    ];
    for (const [prefix, kind, retryable] of table) {
      setPostSyncVerifyService(fakeService(async () => {
        throw new Error(`${prefix}: boom`);
      }));
      const outcome = await postSyncVerifyTool.handler({ reportPath: 'ok.md' }, ctx());
      expect(outcome.ok).toBe(false);
      expect(outcome.error?.code).toBe(prefix);
      expect(outcome.error?.kind).toBe(kind);
      expect(outcome.error?.retryable).toBe(retryable);
    }
  });

  it('⑤ 非 AppError → TOOL_INTERNAL 且 message 截断到 200 字符', async () => {
    writeFileSync(path.join(sandboxRoot, 'ok.md'), '# ok', 'utf-8');
    setPostSyncVerifyService(fakeService(async () => {
      throw new Error('X'.repeat(500));
    }));
    const outcome = await postSyncVerifyTool.handler({ reportPath: 'ok.md' }, ctx());
    expect(outcome.ok).toBe(false);
    expect(outcome.error?.code).toBe('TOOL_INTERNAL');
    expect(outcome.error?.kind).toBe('internal');
    expect((outcome.error?.message ?? '').length).toBe(200);
  });

  it('⑥ 正例：data.completedCount / trackingCount 投影正确', async () => {
    writeFileSync(path.join(sandboxRoot, 'ok.md'), '# ok', 'utf-8');
    const completedRecords: VerificationRecord[] = [
      { 编号: '已完成-1', 结论: '验证通过', 时间戳: 't', 范围: '全部', 备注: '无', 实证路径: 'p1' },
      { 编号: '已完成-2', 结论: '待验证', 时间戳: 't', 范围: '全部', 备注: '缺', 实证路径: 'p2' },
    ];
    const trackingRecords: TrackingItem[] = [
      { 追踪编号: 'D-01', 当前状态: '待授权', 落地前置条件: 'x', 阻塞原因: '无', 红线约束标识: '是' },
    ];
    setPostSyncVerifyService(fakeService(async () => ({
      verifyId: 'vid-9', verifiedAt: '2026-12-22T00:00:00.000Z', range: '全部',
      completedRecords, trackingRecords, document: 'DOC-全量',
    })));
    const outcome = await postSyncVerifyTool.handler({ reportPath: 'ok.md' }, ctx());
    expect(outcome.ok).toBe(true);
    const data = outcome.data as {
      verifyId: string; verifiedAt: string; range: string; document: string;
      completedCount: number; trackingCount: number;
    };
    expect(data.verifyId).toBe('vid-9');
    expect(data.verifiedAt).toBe('2026-12-22T00:00:00.000Z');
    expect(data.range).toBe('全部');
    expect(data.document).toBe('DOC-全量');
    expect(data.completedCount).toBe(2);
    expect(data.trackingCount).toBe(1);
    expect(outcome.summary).toContain('已完成 2 项');
    expect(outcome.summary).toContain('追踪 1 项');
  });
});
