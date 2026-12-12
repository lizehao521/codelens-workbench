/**
 * 对抗复制体独立性判据（attribution=human，用户 2026-12-06 指示「往好的改」）。
 *
 * 缺陷背景：对抗审查员（复制体）首轮上下文只有主审查员的报告 JSON，没有源码——
 * 它只能质疑报告内部一致性，无法发现误报/漏报，是「回声」而非「对账」；
 * 且两角色共用同一份 creds，同源模型盲区相关，对抗收敛信号失真。
 *
 * 三条不变式：
 *  1. 独立测量权：审查/适配/页面设计三个流程，对抗体首轮上下文必须含原始源码。
 *  2. 异构复制体：配置 challengerCreds 时对抗体走独立凭据，主审查员凭据不受影响。
 *  3. 向后兼容：未配置 challengerCreds 时回退主凭据，行为与旧版一致。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AdversaryService } from '../../src/services/code-review/adversary.service.js';
import { loadReviewConfig } from '../../src/services/code-review/config.js';
import { FullstackAdversaryService } from '../../src/services/fullstack-adapt/fullstack-adversary.service.js';
import { loadAdaptConfig } from '../../src/services/fullstack-adapt/config.js';
import type { OpenAICompatibleAdapter } from '../../src/providers/openai-compatible.adapter.js';

let sandboxRoot: string;
const reviewConfig = loadReviewConfig({});
const adaptConfig = loadAdaptConfig({});
const creds = { baseUrl: 'https://test', apiKey: 'k', model: 'm' };
const challengerCreds = { baseUrl: 'https://challenger', apiKey: 'ck', model: 'cm' };
const SOURCE_MARKER = 'export const x = 1;';

function ctx() {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

/** 记录每次 chat 请求（凭据 + messages），按序返回预设响应。 */
function recordingAdapter(responses: readonly string[]) {
  const calls: Array<{ baseUrl: string; apiKey: string; model: string; messages: Array<{ role: string; content: string }> }> = [];
  let i = 0;
  const chat = vi.fn(async (req: (typeof calls)[number]) => {
    calls.push(req);
    const content = responses[i] ?? '{}';
    i += 1;
    return { content, finishReason: 'stop', usage: { promptTokens: 0, completionTokens: 0 }, toolCalls: [] };
  });
  return { adapter: { chat } as unknown as OpenAICompatibleAdapter, calls };
}

const flat = (messages: Array<{ content: string }>) => messages.map((m) => m.content).join('\n');

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-indep-'));
  writeFileSync(path.join(sandboxRoot, 'test.ts'), SOURCE_MARKER + '\n');
  mkdirSync(path.join(sandboxRoot, 'client/src'), { recursive: true });
  writeFileSync(path.join(sandboxRoot, 'client/src/test.tsx'), SOURCE_MARKER + '\n');
});

afterEach(() => {
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('独立测量权：对抗体首轮上下文必须含源码', () => {
  it('code-review 审查流程：对抗体看得到原始源码，而不只是报告', async () => {
    const { adapter, calls } = recordingAdapter(['{"issues":[]}', '{"disputes":[]}']);
    const svc = new AdversaryService(reviewConfig, adapter, creds, { concurrentSupported: true });
    await svc.adversarialReview({ scope: 'test.ts', granularity: '文件级', rounds: 3, disputeThreshold: 20 }, ctx());
    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(flat(calls[1]!.messages)).toContain(SOURCE_MARKER);
  });

  it('fullstack 适配流程：对抗体看得到工程源码', async () => {
    const { adapter, calls } = recordingAdapter(['{"changes":[]}', '{"disputes":[]}']);
    const svc = new FullstackAdversaryService(adaptConfig, adapter, creds, { concurrentSupported: true });
    await svc.adversarialAdapt({ scope: 'client', granularity: '前端层', rounds: 3, disputeThreshold: 20 }, ctx());
    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(flat(calls[1]!.messages)).toContain(SOURCE_MARKER);
  });

  it('fullstack 页面设计流程：对抗体看得到工程源码', async () => {
    const { adapter, calls } = recordingAdapter(['{"pageDesign":{"pageId":"p1"}}', '{"disputes":[]}']);
    const svc = new FullstackAdversaryService(adaptConfig, adapter, creds, { concurrentSupported: true });
    await svc.adversarialDesign({ scope: 'client', granularity: '前端层', rounds: 3, disputeThreshold: 20 }, ctx());
    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(flat(calls[1]!.messages)).toContain(SOURCE_MARKER);
  });
});

describe('异构复制体：challengerCreds 生效且主凭据不受影响', () => {
  it('code-review：对抗体走独立凭据，主审查员仍走原凭据', async () => {
    const { adapter, calls } = recordingAdapter(['{"issues":[]}', '{"disputes":[]}']);
    const svc = new AdversaryService(reviewConfig, adapter, creds, { concurrentSupported: true, challengerCreds });
    await svc.adversarialReview({ scope: 'test.ts', granularity: '文件级', rounds: 3, disputeThreshold: 20 }, ctx());
    expect(calls[0]!.model).toBe('m');
    expect(calls[0]!.baseUrl).toBe('https://test');
    expect(calls[1]!.model).toBe('cm');
    expect(calls[1]!.baseUrl).toBe('https://challenger');
    expect(calls[1]!.apiKey).toBe('ck');
  });

  it('fullstack：对抗体走独立凭据，主设计员仍走原凭据', async () => {
    const { adapter, calls } = recordingAdapter(['{"changes":[]}', '{"disputes":[]}']);
    const svc = new FullstackAdversaryService(adaptConfig, adapter, creds, { concurrentSupported: true, challengerCreds });
    await svc.adversarialAdapt({ scope: 'client', granularity: '前端层', rounds: 3, disputeThreshold: 20 }, ctx());
    expect(calls[0]!.model).toBe('m');
    expect(calls[1]!.model).toBe('cm');
    expect(calls[1]!.apiKey).toBe('ck');
  });

  it('未配置 challengerCreds → 回退主凭据（向后兼容）', async () => {
    const { adapter, calls } = recordingAdapter(['{"issues":[]}', '{"disputes":[]}']);
    const svc = new AdversaryService(reviewConfig, adapter, creds, { concurrentSupported: true });
    await svc.adversarialReview({ scope: 'test.ts', granularity: '文件级', rounds: 3, disputeThreshold: 20 }, ctx());
    expect(calls[1]!.model).toBe('m');
    expect(calls[1]!.apiKey).toBe('k');
  });
});
