/**
 * 刀1 / P0-3：知识库 writer 真实落盘判据。
 *
 * 验证 maybeDepositLesson 在「有 Judge 判决」路径上，把 Judge 验证过的经验文案
 * 追加进知识库文件（真实 IO 接驳，非纯函数）：
 *   1. 文件缺失 → 先以 {"items":[]} 种子创建，再追加条目；
 *   2. 只写安全内容（title + 正文片段），不含密钥；
 *   3. 写出的 JSON 结构与 MCP kb_search/kb_list 的消费形状一致（items 数组）。
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let kbFile: string;
let dir: string;

beforeEach(() => {
  // 必须在模块加载前注入 KB_FILE：agent-lesson-deposit 在 import 时解析文件位置。
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-kb-writer-'));
  kbFile = path.join(dir, 'knowledge-base.json');
  process.env.KB_FILE = kbFile;
  vi.resetModules();
});

afterEach(() => {
  process.env.KB_FILE = '';
  vi.resetModules();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // 清理失败不影响测试结论（环境侧 best-effort）。
  }
});

async function loadDeposit() {
  // 动态 import 让 KB_FILE 在模块求值前生效。
  return await import('../src/services/agent/agent-lesson-deposit.js');
}

function fakeSession() {
  const now = Date.now();
  return {
    id: 'sess-1', title: '对接测试', provider: 'p', model: 'm', channel_mode: 'auto',
    degraded: 0, message_count: 2, total_tokens: 0, device_token_hash: null,
    recovery_code_hash: null, recovery_code_used_at: null, recovery_failed_count: 0,
    recovery_locked_until: null, summary: null, thinking_level: 1, project: '默认',
    created_at: now, updated_at: now,
  } as const;
}

describe('knowledge-base writer（真实接驳）', () => {
  it('文件缺失 → 种子创建并追加 Judge lesson，落盘形状与 MCP 消费一致', async () => {
    const { maybeDepositLesson } = await loadDeposit();

    const policy = {
      lessonsFor: () => ['此前任务中工具调用成功率偏低。执行前先核对参数、沙箱路径与权限边界。'],
      applyFromJudge: () => null,
    } as never;

    const judge = {
      judge: () => ({
        verdict: 'fail' as const,
        score: 40,
        runId: 7,
        verdicts: [{ criterion: 'tool.success_rate', status: 'fail' as const }],
      }),
    } as never;

    maybeDepositLesson({
      deps: {
        policy: policy as never,
        judge: judge as never,
        toolCalls: { listBySession: () => [] } as never,
      },
      callbacks: {
        activeTraces: new Map([['sess-1', 'tr-1']]),
        nonMeasureSessions: new Set(),
        recordSpan: vi.fn(),
        runRsiBridge: vi.fn(),
      },
      session: fakeSession(),
      finishReason: 'stop',
      iteration: 2,
      usage: { promptTokens: 10, completionTokens: 5 },
      tokenBudget: 1000,
    });

    const raw = readFileSync(kbFile, 'utf8');
    const parsed = JSON.parse(raw) as { items: Array<{ id: string; title: string; body: string; tags: string[] }> };
    expect(Array.isArray(parsed.items)).toBe(true);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]!.title).toBe('对接测试');
    expect(parsed.items[0]!.body).toContain('工具调用成功率偏低');
    expect(Array.isArray(parsed.items[0]!.tags)).toBe(true);
  });

  it('写入内容只含 title+正文，不含密钥字段', async () => {
    const { maybeDepositLesson } = await loadDeposit();

    const policy = {
      lessonsFor: () => ['经验一'],
      applyFromJudge: () => null,
    } as never;
    const judge = {
      judge: () => ({
        verdict: 'fail' as const, score: 10, runId: 8,
        verdicts: [{ criterion: 'loop.health', status: 'fail' as const }],
      }),
    } as never;

    maybeDepositLesson({
      deps: { policy: policy as never, judge: judge as never, toolCalls: { listBySession: () => [] } as never },
      callbacks: {
        activeTraces: new Map([['sess-1', 'tr-1']]),
        nonMeasureSessions: new Set(),
        recordSpan: vi.fn(),
        runRsiBridge: vi.fn(),
      },
      session: fakeSession(),
      finishReason: 'stop',
      iteration: 1,
      usage: { promptTokens: 1, completionTokens: 1 },
      tokenBudget: 100,
    });

    const raw = readFileSync(kbFile, 'utf8');
    // 写入的 JSON 不含任何密钥类字段名。
    expect(raw).not.toMatch(/secret|key|token|password/i);
  });
});