/**
 * 判据（C1·Act）：buildView → native 工具轮 → executor → fs.write 的真实链路；
 * 高占用必须拒写且不落盘，低占用写入不受影响。
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { createRuntime, type Runtime } from '../../runtime.js';

let fake: http.Server;
let upstream = '';
let billedPrompt = 0;
let invocation = 0;
let requestedModel = '';
let runtime: Runtime;
let app: http.Server;
let base: string;
let tmp: string;
let target: string;

beforeEach(async () => {
  tmp = mkdtempSync(path.join(tmpdir(), 'codelens-write-wire-'));
  runtime = createRuntime({ dbPath: path.join(tmp, 'wire.db') });
  app = createApp({ runtime, autoStartModelSync: false }).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => app.once('listening', resolve));
  base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  invocation = 0;
  requestedModel = `qa-${randomUUID()}`;
  fake = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (part) => { raw += part; });
    req.on('end', () => {
      const body = JSON.parse(raw) as { tools?: Array<{ function?: { name?: string } }> };
      const isProbe = body.tools?.some((t) => t.function?.name === '__probe__');
      if (isProbe) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: null,
          tool_calls: [{ id: 'probe', type: 'function', function: { name: '__probe__', arguments: '{}' } }] }, finish_reason: 'tool_calls' }],
        usage: { prompt_tokens: 8, completion_tokens: 4 } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const chunk = (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`);
      if (invocation++ === 0) {
        const args = JSON.stringify({ path: path.basename(target), operation: 'create', content: 'controlled QA data' });
        chunk({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_write_gate', type: 'function',
          function: { name: 'fs_write', arguments: args } }] }, finish_reason: 'tool_calls' }],
        usage: { prompt_tokens: billedPrompt, completion_tokens: 20 } });
      } else {
        chunk({ choices: [{ index: 0, delta: { content: '已完成' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 200, completion_tokens: 5 } });
      }
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve));
  upstream = `http://127.0.0.1:${(fake.address() as AddressInfo).port}/v1`;
  target = path.join(runtime.sandboxRoot, `.qa-write-wire-${randomUUID()}.txt`);
});
afterEach(async () => {
  await new Promise<void>((resolve) => { app.close(() => resolve()); app.closeAllConnections(); });
  await new Promise<void>((resolve) => { fake.close(() => resolve()); fake.closeAllConnections(); });
  await runtime.close();
  if (existsSync(target)) rmSync(target); // this test alone owns the UUID path
  try {
    rmSync(tmp, { recursive: true, force: true });
  } catch (err) {
    console.warn('[qa] 清理临时目录失败（忽略）:', err instanceof Error ? err.message : err);
  }
});

async function runWrite(billedPromptTokens: number) {
  billedPrompt = billedPromptTokens;
  const res = await fetch(`${base}/api/v1/agent/stream`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'custom', customBaseUrl: upstream, model: requestedModel, apiKey: 'test-only-key',
      message: '只写入指定测试文件', tools: ['fs.write'], channelMode: 'native', maxTokens: 256 }),
  });
  expect(res.status).toBe(200);
  const wire = await res.text();
  return wire.split(/\r?\n\r?\n/).map((frame) => {
    const name = /^event: ([^\r\n]+)/m.exec(frame)?.[1] ?? '';
    const data = /^data: (.+)$/m.exec(frame)?.[1];
    return { name, data: data ? JSON.parse(data) as Record<string, any> : {} };
  }).filter((e) => e.name.length > 0);
}

describe('buildView → native 工具轮 → executor → fs.write 的真实写闸', () => {
  it('上游 prompt 用量推高到 90% 后拒写，且持久化未执行回执', async () => {
    const events = await runWrite(121_000); // custom 模型窗口为 128000
    const result = events.find((e) => e.name === 'tool_result');
    expect(result?.data.error?.code).toBe('WRITE_GATE_CLOSED');
    expect(existsSync(target)).toBe(false);
    const row = runtime.db.get<{ status: string; result_summary: string }>(
      "SELECT status, result_summary FROM tool_calls WHERE call_id = 'call_write_gate'",
    );
    expect(row?.status).toBe('failed');
    expect(row?.result_summary).toContain('NOT_RUN');
  });
  it('低占用写入仍可成功，没有把所有工具调用都拦掉', async () => {
    const events = await runWrite(200);
    expect(events.find((e) => e.name === 'tool_result')?.data.status).toBe('success');
    expect(readFileSync(target, 'utf8')).toBe('controlled QA data');
  });
});
