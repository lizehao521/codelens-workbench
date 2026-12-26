/**
 * 判据（C1·Judge）：真 HTTP 上游 → SSE → RunState 的推理独占终局；
 * 要求发错误、不发 done、不落空 assistant 消息，正常正文仍成功。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { createRuntime, type Runtime } from '../../runtime.js';

let fake: http.Server;
let app: http.Server;
let runtime: Runtime;
let dbDir: string;
let target = { text: '', reasoning: '' };
let base = '';
let upstream = '';
let requestedModel = '';

beforeEach(async () => {
  target = { text: '', reasoning: '' };
  requestedModel = `qa-${randomUUID()}`;
  dbDir = mkdtempSync(path.join(tmpdir(), 'codelens-final-answer-'));
  fake = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (part) => { raw += part; });
    req.on('end', () => {
      const body = JSON.parse(raw) as { stream?: boolean; tools?: Array<{ function?: { name?: string } }> };
      if (body.tools?.some((t) => t.function?.name === '__probe__')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: null,
          tool_calls: [{ id: 'probe', type: 'function', function: { name: '__probe__', arguments: '{}' } }] }, finish_reason: 'tool_calls' }],
        usage: { prompt_tokens: 8, completion_tokens: 4 } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const chunk = (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`);
      if (target.reasoning) chunk({ choices: [{ index: 0, delta: { reasoning_content: target.reasoning } }] });
      if (target.text) chunk({ choices: [{ index: 0, delta: { content: target.text } }] });
      chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 200, completion_tokens: 20 } });
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve));
  upstream = `http://127.0.0.1:${(fake.address() as AddressInfo).port}/v1`;
  runtime = createRuntime({ dbPath: path.join(dbDir, 'test.db') });
  app = createApp({ runtime, autoStartModelSync: false }).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => app.once('listening', resolve));
  base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => { app.close(() => resolve()); app.closeAllConnections(); });
  await new Promise<void>((resolve) => { fake.close(() => resolve()); fake.closeAllConnections(); });
  await runtime.close();
  try {
    rmSync(dbDir, { recursive: true, force: true });
  } catch (err) {
    console.warn('[qa] 清理临时 DB 目录失败（忽略）:', err instanceof Error ? err.message : err);
  }
});

async function runOnce(): Promise<{ name: string; data: Record<string, unknown> }[]> {
  const res = await fetch(`${base}/api/v1/agent/stream`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'custom', customBaseUrl: upstream, model: requestedModel, apiKey: 'test-only-key',
      message: '请给出最终答案', tools: ['fs.read'], channelMode: 'native', maxTokens: 256 }),
  });
  expect(res.status).toBe(200);
  const wire = await res.text();
  return wire.split(/\r?\n\r?\n/).map((frame) => {
    const name = /^event: ([^\r\n]+)/m.exec(frame)?.[1] ?? '';
    const data = /^data: (.+)$/m.exec(frame)?.[1];
    return { name, data: data ? JSON.parse(data) as Record<string, unknown> : {} };
  }).filter((e) => e.name.length > 0);
}

describe('推理独占的真实 HTTP → SSE → RunState 终局', () => {
  it('stop 但只有推理：发错误，不发 done，也不写空答案消息', async () => {
    target = { text: '', reasoning: '思考过程，不应作为交付答案' };
    const events = await runOnce();
    expect(events.some((e) => e.name === 'reasoning')).toBe(true);
    expect(events.find((e) => e.name === 'error')?.data.code).toBe('UPSTREAM_NO_ANSWER');
    expect(events.some((e) => e.name === 'done')).toBe(false);
    const run = runtime.db.get<{ status: string; report_json: string }>('SELECT status, report_json FROM agent_runs ORDER BY started_at DESC LIMIT 1');
    expect(run?.status).toBe('error');
    const report = JSON.parse(run!.report_json) as { outcome: string; errorCount: number };
    expect(report.outcome).toBe('error');
    expect(report.errorCount).toBeGreaterThan(0);
    expect(runtime.db.get<{ n: number }>("SELECT count(*) AS n FROM messages WHERE role='assistant'")?.n).toBe(0);
  });
  it('有正文与推理的 stop 仍是正常成功', async () => {
    target = { text: '这里是答案', reasoning: '内部推理' };
    const events = await runOnce();
    expect(events.find((e) => e.name === 'done')?.data.finishReason).toBe('stop');
    expect(events.some((e) => e.name === 'error')).toBe(false);
    expect(runtime.db.get<{ content: string }>("SELECT content FROM messages WHERE role='assistant' LIMIT 1")?.content).toBe('这里是答案');
  });
});
