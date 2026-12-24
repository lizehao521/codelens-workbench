/**
 * R52-C1 · 自适应 token 预算扩展历史接线（RunStateService.budgetAdjustment）。
 *
 * 诊断（方向一 · 空转 / 未接线）：`RunBudgetAdjustmentRecord` 类型、`state.budgetAdjustments`、
 * `report.budgetAdjustments`（类型注释「A：运行中自适应扩展过的 token 预算」）+ 写方法
 * `RunStateService.budgetAdjustment()` 全都在，但 server/src 去注释扫描 **0 个调用方**；
 * `extendTokenBudget()` 的布尔返回值在唯一生产调用点（agent-loop 每轮循环头）被丢弃
 * → `budgetAdjustments` 永远 `[]`，报告里的「扩展历史」名不副实。
 *
 * 本文件钉死：扩展真发生时写记录（from → to / atStep / kind）；端到端小预算 run 的
 * report.budgetAdjustments 能看到这次扩展；默认预算（UNLIMITED / step 0）不产生记录（零回归）。
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { config } from '../src/config/env.js';
import { createDb } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { RunStateService } from '../src/services/agent/run-state.service.js';
import { FakeLlm, type SseEvent } from './fixtures/fake-llm.js';
import { postJson, runAgentStream } from './fixtures/agent-http.js';

describe('R52-C1 · budgetAdjustment 落库 + 投影', () => {
  it('写入后 state 与 report 都可见（记录形状：kind/from/to/atStep/at）', async () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    try {
      const svc = new RunStateService(db);
      svc.start({ runId: 'run_adj', sessionId: 'se_r52', provider: 'p', model: 'm', channel: 'native' });
      await svc.budgetAdjustment('run_adj', { kind: 'tokens', from: 1280, to: 2560, atStep: 2, at: 1 });
      expect(svc.get('run_adj')!.budgetAdjustments).toEqual([
        { kind: 'tokens', from: 1280, to: 2560, atStep: 2, at: 1 },
      ]);
      const report = await svc.finish('run_adj', 'ok', 'stop', { promptTokens: 1, completionTokens: 0 });
      expect(report!.budgetAdjustments).toEqual([{ kind: 'tokens', from: 1280, to: 2560, atStep: 2, at: 1 }]);
    } finally {
      db.close();
    }
  });

  it('静态接线：agent-loop 消费 extendTokenBudget 返回值并写 budgetAdjustment', () => {
    const src = readFileSync(new URL('../src/services/agent/agent-loop.service.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/if \(extendTokenBudget\(budget, usedNow\)\)/);
    expect(src).toContain('budgetAdjustment(runId,');
  });
});

// ── 端到端：FakeLlm + 真 HTTP（小预算 → 真实触发软预算扩展） ─────────────────

let fake: FakeLlm;
let runtime: Runtime;
let server: http.Server;
let base: string;
let tmpRoot: string;

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-r52-adj-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'r52-adj.db') });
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
    /* best-effort：宿主删除守卫偶发超时不影响结论 */
  }
});

function agentBody(message: string): Record<string, unknown> {
  return {
    provider: 'custom',
    customBaseUrl: fake.baseUrl,
    model: 'fake-model-1',
    apiKey: 'test-key-r52',
    message,
    channelMode: 'auto',
    tools: ['fs.write'],
    temperature: 0.2,
    maxTokens: 512,
  };
}

describe('R52-C1 · 小预算 run 的扩展历史（端到端）', () => {
  it('用量越过首档软预算 → report.budgetAdjustments 记录 1280 → 2560', { timeout: 60_000 }, async () => {
    const prevF = config.agentTokenBudgetFactor;
    const prevM = config.agentTokenBudgetMaxFactor;
    config.agentTokenBudgetFactor = 0.01; // 128000 × 0.01 = 1280
    config.agentTokenBudgetMaxFactor = 0.02; // 128000 × 0.02 = 2560
    try {
      const relDir = path.relative(runtime.sandboxRoot, path.join(runtime.sandboxRoot, 'r52-data')).split(path.sep).join('/');
      mkdirSync(path.join(runtime.sandboxRoot, 'r52-data'), { recursive: true });
      fake.script([
        {
          toolCall: {
            id: 'call_r52_1',
            name: 'fs_write',
            arguments: JSON.stringify({ path: `${relDir}/note.txt`, operation: 'create', content: 'r52' }),
          },
          usage: { prompt_tokens: 1300, completion_tokens: 20 }, // 1320 ≥ 1280 首档
        },
        { text: '已完成。' },
      ]);

      const events: SseEvent[] = [];
      const { status } = await runAgentStream(
        base,
        agentBody('写个文件'),
        async (event) => {
          events.push(event);
          if (event.name === 'tool_approval_required') {
            await postJson(base, `/api/v1/approvals/${event.data.approvalId}`, {
              token: event.data.approvalToken,
              decision: 'allow_once',
            });
          }
        },
        [],
      );
      expect(status).toBe(200);
      expect(events.find((e) => e.name === 'done')!.data.finishReason).toBe('stop');
      // 让 finish 的落库链（同步）与收尾事件的微任务先跑完。
      await new Promise((resolve) => setTimeout(resolve, 50));

      const row = runtime.db.get<{ state_json: string; report_json: string | null }>(
        'SELECT state_json, report_json FROM agent_runs ORDER BY started_at DESC LIMIT 1',
      );
      expect(row).toBeTruthy();
      const state = JSON.parse(row!.state_json) as { budgetAdjustments: Array<Record<string, unknown>> };
      const report = JSON.parse(row!.report_json!) as { budgetAdjustments: Array<Record<string, unknown>> };
      expect(state.budgetAdjustments.length).toBeGreaterThanOrEqual(1);
      expect(state.budgetAdjustments[0]).toMatchObject({ kind: 'tokens', from: 1280, to: 2560, atStep: 2 });
      expect(report.budgetAdjustments).toEqual(state.budgetAdjustments);
    } finally {
      config.agentTokenBudgetFactor = prevF;
      config.agentTokenBudgetMaxFactor = prevM;
    }
  });

  it('零回归：默认预算（16×contextWindow 级）不扩展 → budgetAdjustments 仍为空数组', { timeout: 60_000 }, async () => {
    const relDir = path.relative(runtime.sandboxRoot, path.join(runtime.sandboxRoot, 'r52-default')).split(path.sep).join('/');
    mkdirSync(path.join(runtime.sandboxRoot, 'r52-default'), { recursive: true });
    writeFileSync(path.join(runtime.sandboxRoot, relDir, 'note.txt'), 'probe', 'utf8');
    fake.script([
      { toolCall: { id: 'call_r52_2', name: 'fs_read', arguments: JSON.stringify({ path: `${relDir}/note.txt` }) } },
      { text: '读完了。' },
    ]);
    const events: SseEvent[] = [];
    const { status } = await runAgentStream(base, agentBody('读个文件'), (e) => {
      events.push(e);
    }, []);
    expect(status).toBe(200);
    expect(events.find((e) => e.name === 'done')!.data.finishReason).toBe('stop');
    await new Promise((resolve) => setTimeout(resolve, 50));
    const row = runtime.db.get<{ state_json: string }>(
      'SELECT state_json FROM agent_runs ORDER BY started_at DESC LIMIT 1',
    );
    const state = JSON.parse(row!.state_json) as { budgetAdjustments: unknown[] };
    expect(state.budgetAdjustments).toEqual([]);
  });
});
