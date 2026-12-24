/**
 * 轮 47 · R47-C2 判据：上游 usage 的数字入口口径 = **有限非负**。
 *
 * 上游是外部不可信数据：`{"prompt_tokens":-5}`（合法 JSON 的非法数值）与
 * `{"prompt_tokens":1e999}`（JSON.parse → Infinity）都不是账单。
 * 旧守卫只写 `typeof === 'number'` → 负值 / Infinity 直通 agent-loop 账本累计与
 * `BudgetAuthority.noteTurnTokens` 熔断采样窗：负样本到 `velocityBreaker` 直接
 * fail-closed 跳闸（整会话 BUDGET_DENIED(circuit_open)），Infinity 进 usage 汇总
 * 于 JSON.stringify 后成 null。与 R46-C2 的 usage_json 读侧（有限非负）同口径。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/provider-usage-ingest-finite.test.ts
 */
import { describe, expect, it } from 'vitest';
import { OpenAICompatibleAdapter, parseUpstreamSSE } from '../src/providers/openai-compatible.adapter.js';
import type { ChatParams } from '../src/providers/openai-compatible.adapter.js';
import type { UpstreamEvent } from '../src/types/index.js';

const FAKE_KEY = 'sk-testkey1234567890';

function params(overrides: Partial<ChatParams> = {}): ChatParams {
  return {
    baseUrl: 'https://api.example.com/v1',
    apiKey: FAKE_KEY,
    model: 'test-model',
    messages: [{ role: 'user', content: 'hello' }],
    temperature: 0.3,
    maxTokens: 512,
    stream: true,
    ...overrides,
  };
}

function streamFrom(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(encoder.encode(chunks[index]!));
        index += 1;
        return;
      }
      controller.close();
    },
  });
}

async function drain(stream: ReadableStream<Uint8Array>): Promise<UpstreamEvent[]> {
  const events: UpstreamEvent[] = [];
  for await (const event of parseUpstreamSSE(stream)) events.push(event);
  return events;
}

function doneUsage(events: UpstreamEvent[]): { promptTokens: number; completionTokens: number } | undefined {
  const done = events.find((e) => e.type === 'done');
  return done?.type === 'done' ? done.usage : undefined;
}

describe('R47-C2 · SSE usage 入口：负值 / 1e999 一律当「没给」', () => {
  it('负 prompt_tokens 不得进账单（按 0，而不是 -5）', async () => {
    const events = await drain(
      streamFrom([
        'data: {"choices":[{"delta":{"content":"hi"}}],"usage":{"prompt_tokens":-5,"completion_tokens":3}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );
    expect(doneUsage(events)).toEqual({ promptTokens: 0, completionTokens: 3 });
  });

  it('1e999（→ Infinity）不得当账单（按 0）', async () => {
    const events = await drain(
      streamFrom([
        'data: {"choices":[],"usage":{"prompt_tokens":1e999,"completion_tokens":3}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );
    expect(doneUsage(events)).toEqual({ promptTokens: 0, completionTokens: 3 });
  });

  it('脏数字不覆盖已累计的合法账单（与「非数字」同语义：保留旧值）', async () => {
    const events = await drain(
      streamFrom([
        'data: {"choices":[{"delta":{"content":"a"}}],"usage":{"prompt_tokens":100,"completion_tokens":20}}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":-1,"completion_tokens":1e999}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );
    expect(doneUsage(events)).toEqual({ promptTokens: 100, completionTokens: 20 });
  });

  it('正常值零漂移（合法账单照旧原样透传）', async () => {
    const events = await drain(
      streamFrom([
        'data: {"choices":[{"delta":{"content":"a"}}],"usage":{"prompt_tokens":777,"completion_tokens":33}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );
    expect(doneUsage(events)).toEqual({ promptTokens: 777, completionTokens: 33 });
  });
});

describe('R47-C2 · 非流式 chat() usage 入口同口径', () => {
  it('负 / Infinity 按 0；正常值原样', async () => {
    // 注意：payload 必须是**原始 JSON 文本**——在 JS 侧写 1e999 再 JSON.stringify 会被
    // 序列化成 null（进不了 Infinity 分支）。这里模拟「上游线上真的回了 1e999」。
    const badBody =
      '{"choices":[{"message":{"content":"ok"},"finish_reason":"stop"}],'
      + '"usage":{"prompt_tokens":-5,"completion_tokens":1e999}}';
    const bad = new OpenAICompatibleAdapter({
      fetchFn: async () =>
        new Response(badBody, { status: 200, headers: { 'Content-Type': 'application/json' } }),
    });
    const r = await bad.chat(params({ stream: false }));
    expect(r.usage).toEqual({ promptTokens: 0, completionTokens: 0 });

    const good = new OpenAICompatibleAdapter({
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 10, completion_tokens: 20 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });
    const g = await good.chat(params({ stream: false }));
    expect(g.usage).toEqual({ promptTokens: 10, completionTokens: 20 });
  });
});
