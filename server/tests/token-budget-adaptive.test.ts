/**
 * 判据 · 自适应 token 预算扩展（R31-C1 · E-02）。
 *
 * 诊断（轮 31 · 静态）：`AGENT_TOKEN_BUDGET_MAX_FACTOR` → `budget.tokenBudgetMax` /
 * `budget.tokenBudgetStep` 写入后 0 读取方（README 却写「自适应硬顶系数」）——
 * 配置是假配置。修复：`extendTokenBudget`（loop-budget.ts 纯函数）+ 主循环每轮开始调用。
 *
 * 语义边界（本文件钉住）：
 *   1. tokenBudget 不是停止条件；扩展只放宽 meta/done 事件、预算降档比例与
 *      judge budget.efficiency 共用的那个分母，不新增任何停止语义；
 *   2. 用量触及当前软预算 → 按 step 上调一档，到 tokenBudgetMax 封顶；
 *   3. 无 step / 无 max / UNLIMITED 默认值 → 不扩展（默认语义零回归）；
 *   4. 端到端：用量越过首档软预算后 done.tokenBudget 真上调（修复前恒=首档值）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/token-budget-adaptive.test.ts
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { config } from '../src/config/env.js';
import { checkTermination, createBudget, deriveTokenBudget, extendTokenBudget } from '../src/services/agent/loop-budget.js';
import { FakeLlm, type SseEvent } from './fixtures/fake-llm.js';
import { runAgentStream } from './fixtures/agent-http.js';

describe('extendTokenBudget · 纯函数语义', () => {
  it('用量未到当前软预算：不扩展（不动 tokenBudget）', () => {
    const b = createBudget({ tokenBudget: 1000, tokenBudgetMax: 4000, tokenBudgetStep: 1000 });
    expect(extendTokenBudget(b, 999)).toBe(false);
    expect(b.tokenBudget).toBe(1000);
  });

  it('用量触及软预算（含等号）：上调一档；未到新一档前不再动', () => {
    const b = createBudget({ tokenBudget: 1000, tokenBudgetMax: 4000, tokenBudgetStep: 1000 });
    expect(extendTokenBudget(b, 1000)).toBe(true);
    expect(b.tokenBudget).toBe(2000);
    expect(extendTokenBudget(b, 1500)).toBe(false);
    expect(b.tokenBudget).toBe(2000);
    expect(extendTokenBudget(b, 2000)).toBe(true);
    expect(b.tokenBudget).toBe(3000);
    expect(extendTokenBudget(b, 3000)).toBe(true);
    expect(b.tokenBudget).toBe(4000);
  });

  it('到顶封顶在 tokenBudgetMax：不越过上限，到顶后恒 false', () => {
    const b = createBudget({ tokenBudget: 1000, tokenBudgetMax: 2500, tokenBudgetStep: 1000 });
    expect(extendTokenBudget(b, 1000)).toBe(true);
    expect(b.tokenBudget).toBe(2000);
    expect(extendTokenBudget(b, 2000)).toBe(true);
    expect(b.tokenBudget).toBe(2500); // min(2500, 2000 + 1000)
    expect(extendTokenBudget(b, 1e9)).toBe(false);
    expect(b.tokenBudget).toBe(2500);
  });

  it('step<=0 / max 缺省 / UNLIMITED 默认值 → 不扩展（默认语义零回归）', () => {
    const noStep = createBudget({ tokenBudget: 100, tokenBudgetMax: 200, tokenBudgetStep: 0 });
    expect(extendTokenBudget(noStep, 1e6)).toBe(false);
    const noMax = createBudget({ tokenBudget: 100, tokenBudgetStep: 100 });
    noMax.tokenBudgetMax = undefined;
    expect(extendTokenBudget(noMax, 1e6)).toBe(false);
    const dflt = createBudget(); // tokenBudget=tokenBudgetMax=UNLIMITED, step=0
    expect(extendTokenBudget(dflt, 1e12)).toBe(false);
    expect(dflt.tokenBudget).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('非有限用量不扩展；扩展不改变「只认 abort / 显式硬闸」的终止语义', () => {
    const b = createBudget({ tokenBudget: 1000, tokenBudgetMax: 4000, tokenBudgetStep: 1000 });
    expect(extendTokenBudget(b, Number.NaN)).toBe(false);
    expect(extendTokenBudget(b, 1000)).toBe(true);
    expect(b.tokenBudget).toBe(2000);
    expect(checkTermination(b, 2000).kind).toBe('continue');
  });

  it('系数 0 = 显式无上限：deriveTokenBudget 返回 UNLIMITED，首档/封顶同值、扩展恒不触发', () => {
    // 2027-01-02：用户要求 token 无上限（AGENT_TOKEN_BUDGET_FACTOR=0 / MAX_FACTOR=0）。
    const unlimited = Number.MAX_SAFE_INTEGER;
    expect(deriveTokenBudget(500_000, 0)).toBe(unlimited);
    expect(deriveTokenBudget(500_000, 2)).toBe(1_000_000);
    expect(deriveTokenBudget(500_000, 4)).toBe(2_000_000);
    expect(deriveTokenBudget(0, 2)).toBe(unlimited); // 上下文未知仍无上限（既有语义）
    const b = createBudget({
      tokenBudget: deriveTokenBudget(500_000, 0),
      tokenBudgetMax: deriveTokenBudget(500_000, 0),
      tokenBudgetStep: 500_000,
    });
    expect(b.tokenBudget).toBe(unlimited);
    expect(b.tokenBudgetMax).toBe(unlimited);
    expect(extendTokenBudget(b, 1e15)).toBe(false); // 到顶（同为 UNLIMITED）→ 不再上调
    expect(b.tokenBudget).toBe(unlimited);
  });
});

// ── 端到端：FakeLlm + 真 HTTP ────────────────────────────────────────────────

let fake: FakeLlm;
let runtime: Runtime;
let server: http.Server;
let base: string;
let tmpRoot: string;

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-r31-budget-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'r31-budget.db') });
  const app = createApp({ runtime, autoStartModelSync: false });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fake = await FakeLlm.start();
});

afterEach(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  await fake.close();
  await runtime.close();
  try {
    rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    /* 清理 best-effort：不影响判定 */
  }
});

function agentBody(message: string): Record<string, unknown> {
  return {
    provider: 'custom',
    customBaseUrl: fake.baseUrl,
    model: 'fake-model-1',
    apiKey: 'test-key-r31',
    message,
    channelMode: 'auto',
    tools: ['fs.read'],
    temperature: 0.2,
    maxTokens: 512,
  };
}

/** 把软预算压到 1280 / 软上限 2560（contextWindow 128000 × 0.01 / 0.02），并能自动还原。 */
async function withTinyBudget(run: () => Promise<void>): Promise<void> {
  const prevF = config.agentTokenBudgetFactor;
  const prevM = config.agentTokenBudgetMaxFactor;
  config.agentTokenBudgetFactor = 0.01;
  config.agentTokenBudgetMaxFactor = 0.02;
  try {
    await run();
  } finally {
    config.agentTokenBudgetFactor = prevF;
    config.agentTokenBudgetMaxFactor = prevM;
  }
}

function seedNote(): void {
  const dir = path.join(runtime.sandboxRoot, 'r31');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'note.txt'), 'token budget probe', 'utf8');
}

describe('R31-C1 · agent loop 自适应 token 预算（端到端）', () => {
  it('用量越过首档软预算 → done.tokenBudget 上调到软上限（修复前恒=1280）', { timeout: 60_000 }, async () => {
    await withTinyBudget(async () => {
      seedNote();
      fake.script([
        {
          toolCall: { id: 'call_r31_1', name: 'fs_read', arguments: JSON.stringify({ path: 'r31/note.txt' }) },
          usage: { prompt_tokens: 1300, completion_tokens: 20 }, // 1320 ≥ 1280 首档
        },
        { text: '已完成。' },
      ]);
      const events: SseEvent[] = [];
      const { status } = await runAgentStream(base, agentBody('读一下 r31/note.txt'), (e) => {
        events.push(e);
      }, []);
      expect(status).toBe(200);
      expect(events.some((e) => e.name === 'error')).toBe(false);
      const meta = events.find((e) => e.name === 'meta')!;
      expect(meta.data.tokenBudget).toBe(1280); // 首档：128000 × 0.01
      const done = events.find((e) => e.name === 'done')!;
      expect(done.data.finishReason).toBe('stop');
      expect(done.data.tokenBudget).toBe(2560); // 上调到软上限：128000 × 0.02
    });
  });

  it('用量远超软上限 → 封顶在 tokenBudgetMax（不越界）', { timeout: 60_000 }, async () => {
    await withTinyBudget(async () => {
      seedNote();
      fake.script([
        {
          toolCall: { id: 'call_r31_2', name: 'fs_read', arguments: JSON.stringify({ path: 'r31/note.txt' }) },
          usage: { prompt_tokens: 5000, completion_tokens: 30 },
        },
        { text: '已完成。' },
      ]);
      const events: SseEvent[] = [];
      const { status } = await runAgentStream(base, agentBody('再读一下 r31/note.txt'), (e) => {
        events.push(e);
      }, []);
      expect(status).toBe(200);
      const done = events.find((e) => e.name === 'done')!;
      expect(done.data.tokenBudget).toBe(2560); // 封顶，不是 5030 或 1280+5000
    });
  });
});
