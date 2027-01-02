/**
 * attribution=human
 * 判据：循环检测在真实 agent loop 里的接线（R151 事故复盘新增）。
 *
 * 事故背景：主会话对同一 `git diff --no-index` 连发 3 次（输出被截断，模型没照
 * 截断提示改用 fs.read），LoopDetector 判 abort，整轮 run 以 aborted 结束。
 * 但此前只有 LoopDetector 状态机单测，**「检测器 → tool 回执 → run 中止」这条
 * 真实接线没有任何判据**，中止文案也不点名工具，事后只能翻日志。
 *
 * 本判据钉住三件事：
 *   ① 连续 3 次同一调用：第 1 次正常、第 2 次警告进 role:tool 回执、第 3 次中止；
 *   ② 中止时 done.finishReason = 'aborted'，且不发 error 帧；
 *   ③ 第 2/3 条回执文案点名工具（可自解释），第 3 条不再带真实工具输出。
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { FakeLlm, type SseEvent } from './fixtures/fake-llm.js';
import { runAgentStream } from './fixtures/agent-http.js';

let fake: FakeLlm;
let runtime: Runtime;
let server: http.Server;
let base: string;
let tmpRoot: string;

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-loopguard-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'loopguard.db') });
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
  } catch (err) {
    console.warn('[test-cleanup] 临时目录清理失败（不影响测试结论）:', err instanceof Error ? err.message : err);
  }
});

describe('loop-guard 真实接线（检测器 → tool 回执 → run 中止）', () => {
  it(
    '连续 3 次同一调用：第 2 次回执带警告、第 3 次中止（aborted，文案点名工具）',
    { timeout: 30_000 },
    async () => {
      const relDir = 'loop-guard-case';
      const absDir = path.join(runtime.sandboxRoot, relDir);
      mkdirSync(absDir, { recursive: true });
      writeFileSync(path.join(absDir, 'note.txt'), 'hello loop guard', 'utf8');
      const args = JSON.stringify({ path: `${relDir}/note.txt` });
      fake.script([
        { toolCall: { id: 'call_loop_1', name: 'fs_read', arguments: args } },
        { toolCall: { id: 'call_loop_2', name: 'fs_read', arguments: args } },
        { toolCall: { id: 'call_loop_3', name: 'fs_read', arguments: args } },
      ]);

      const events: SseEvent[] = [];
      const { status } = await runAgentStream(
        base,
        {
          provider: 'custom',
          customBaseUrl: fake.baseUrl,
          model: 'fake-model-1',
          apiKey: 'test-key-loop-guard',
          message: '读一下 note.txt',
          channelMode: 'auto',
          tools: ['fs.read'],
          maxIterations: 8,
          temperature: 0.2,
          maxTokens: 1024,
        },
        (event) => {
          events.push(event);
        },
      );

      expect(status).toBe(200);
      expect(events.map((e) => e.name)).not.toContain('error');
      const done = events.find((e) => e.name === 'done');
      expect(done?.data.finishReason).toBe('aborted');

      const msgs = runtime.db.all<Record<string, any>>(
        "SELECT content, tool_call_id FROM messages WHERE role = 'tool' " +
          "AND tool_call_id IN ('call_loop_1','call_loop_2','call_loop_3') ORDER BY seq",
      );
      expect(msgs).toHaveLength(3);

      // ① 第 1 次正常：真实工具输出，不带重复警告
      expect(String(msgs[0].content)).toContain('hello loop guard');
      expect(String(msgs[0].content)).not.toContain('重复');

      // ② 第 2 次：警告前置进同一条 role:tool 回执，且点名工具（模型能看懂是哪个调用）
      expect(String(msgs[1].content)).toContain('你正在重复同一个调用');
      expect(String(msgs[1].content)).toContain('fs.read');

      // ③ 第 3 次：只剩中止提示（不再附真实工具输出），点名工具与次数
      const third = String(msgs[2].content);
      expect(third).toContain('检测到同一调用连续重复 3 次');
      expect(third).toContain('fs.read');
      expect(third).not.toContain('hello loop guard');
    },
  );
});
