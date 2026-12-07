/**
 * RSI 核心执行器：HTTP 请求、重试、历史清理、代际标记
 *
 * 从 seed-agent-loop.ts 拆分而来，集中管理执行循环的基础设施。
 */

import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { createDb } from '../../src/repositories/db.js';
import { getNextKey } from '../lib/api-key-pool.js';
import { SERVER_ROOT } from '../lib/eval-state.js';
import { BASE, DB_PATH, ROOT } from './config';

/** 基础设施噪声台账 */
export const streamNoise = { requests: 0, timeouts: 0, totalMs: 0, maxMs: 0 };

/**
 * 基础流式 POST 请求
 */
async function postStream(body: Record<string, unknown>): Promise<string> {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    streamNoise.requests += 1;
    let recorded = false;
    const record = (timedOut: boolean): void => {
      if (recorded) return;
      recorded = true;
      const ms = Date.now() - startedAt;
      streamNoise.totalMs += ms;
      streamNoise.maxMs = Math.max(streamNoise.maxMs, ms);
      if (timedOut) streamNoise.timeouts += 1;
    };
    const url = new URL('/api/v1/agent/stream', BASE);
    const data = JSON.stringify(body);
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
      },
      (res) => {
        let buf = '';
        res.on('data', (d) => (buf += d.toString()));
        res.on('end', () => { record(false); resolve(buf); });
      },
    );
    req.on('error', (err) => { record(err.message === 'timeout'); reject(err); });
    req.setTimeout(600_000, () => { req.destroy(new Error('timeout')); });
    req.write(data);
    req.end();
  });
}

/**
 * 带退避重试的流式请求
 */
export async function postStreamWithRetry(
  body: Record<string, unknown>,
  attempts = 4,
): Promise<string> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const sse = await postStream(body);
      const throttled =
        sse.includes('"code":"UPSTREAM_ERROR"') ||
        sse.includes('rate_limited') ||
        sse.includes('breaker_open');
      if (!throttled) return sse;
      lastErr = new Error('上游限流/熔断');
    } catch (e) {
      lastErr = e;
    }
    if (i < attempts - 1) {
      const waitMs = 20_000 * (i + 1);
      console.log(`  ⏳ 上游限流，${waitMs / 1000}s 后重试（${i + 2}/${attempts}）`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/**
 * 从 SSE 响应中提取 sessionId
 */
export function getSessionId(sse: string): string | null {
  const lines = sse.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('event:')) {
      const next = lines[i + 1];
      if (!next?.startsWith('data:')) continue;
      try {
        const d = JSON.parse(next.slice(5).trim());
        if (lines[i].includes('run:start')) return d.sessionId ?? null;
        if (lines[i].includes('meta')) return d.sessionId ?? null;
      } catch { /* skip */ }
    }
  }
  return null;
}

/**
 * 清空会话脚手架（消息 + 工具调用），只保留 π
 */
export function clearHistory(sessionId: string): void {
  const db = createDb(DB_PATH);
  try {
    db.run('DELETE FROM tool_calls WHERE session_id = ?', [sessionId]);
    db.run('DELETE FROM messages WHERE session_id = ?', [sessionId]);
  } catch (e) {
    console.warn(`  ⚠ 清理历史失败（继续）: ${(e as Error).message}`);
  } finally {
    db.close();
  }
}

/**
 * 清掉本会话作用域里的动态工具定义
 */
export function clearForgeScope(sessionId: string): void {
  const dir = path.join(ROOT, 'workspace', 'tmp', 'tools', sessionId);
  try {
    for (const f of readdirSync(dir)) {
      if (f.endsWith('.json')) unlinkSync(path.join(dir, f));
    }
  } catch {
    /* 目录不存在 = 本来就没工具 */
  }
}

/**
 * 代际边界：复用率闸只统计这条 checkpoint 之后的事件
 */
export function markGeneration(sessionId: string): void {
  const dir = path.join(ROOT, 'workspace', 'tmp', 'tools', sessionId);
  try {
    mkdirSync(dir, { recursive: true });
    appendFileSync(
      path.join(dir, 'events.jsonl'),
      `${JSON.stringify({ ts: Date.now(), event: 'generation_checkpoint' })}\n`,
    );
  } catch {
    /* 写不进 checkpoint 就退化为历史窗口，不影响判定 */
  }
}

/**
 * 无头写入豁免
 */
export async function enableHeadlessWrites(): Promise<void> {
  try {
    const cfg = await getJSON('/api/v1/sandbox-permissions');
    await putJSON('/api/v1/sandbox-permissions', {
      allowDirs: cfg.allowDirs ?? [],
      autoApprove: { ...(cfg.autoApprove ?? {}), fsDestructive: true },
    });
    console.log('🔓 已开启无头写入（autoApprove.fsDestructive=true）');
  } catch (e) {
    console.warn(`⚠ 开启无头写入失败（继续）: ${(e as Error).message}`);
  }
}

/** PUT JSON 请求 */
async function putJSON(p: string, body: unknown): Promise<void> {
  const data = JSON.stringify(body);
  const port = process.env.PORT || 8789;
  await new Promise<void>((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: p,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve());
      },
    );
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

/** GET JSON 请求 */
async function getJSON(p: string): Promise<any> {
  return new Promise((resolve, reject) => {
    http.get(BASE + p, (res) => {
      let buf = '';
      res.on('data', (d) => (buf += d.toString()));
      res.on('end', () => {
        try { resolve(JSON.parse(buf)); } catch { reject(new Error('bad json: ' + buf.slice(0, 100))); }
      });
    }).on('error', reject);
  });
}

/**
 * 运行 vitest 验收
 */
export function runVitest(files: string[]): { ok: boolean; summary: string } {
  if (files.length === 0) return { ok: true, summary: '（暂无测试文件）' };
  try {
    execFileSync('npx', ['vitest', 'run', ...files, '--reporter=dot'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 180_000,
      stdio: 'pipe',
    });
    return { ok: true, summary: '全部通过' };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string };
    const out = `${err.stdout ?? ''}\n${err.stderr ?? ''}`.trim();
    const tail = out
      .split('\n')
      .filter((l) => /FAIL|AssertionError|Expected|Received|Error:|✗|×/.test(l))
      .slice(0, 14)
      .join('\n');
    return { ok: false, summary: tail || out.slice(-900) };
  }
}

/**
 * 构建基础请求参数（OOM 修复：默认 maxTokens 2048）
 * 使用 Minis 配置的 nvidia provider（ID: nvidia），避免依赖 RSI_API_KEYS 环境变量。
 */
export function getBaseArgs() {
  return {
    provider: 'nvidia',
    model: process.env.RSI_MODEL ?? 'nvidia/nemotron-3-ultra-550b-a55b',
    channelMode: 'native' as const,
    maxIterations: 15,
    temperature: 0.2,
    maxTokens: 2048,
  };
}

/**
 * 写范围锁（scope lock）：每个 RSI 任务族声明「允许写的沙箱内相对路径前缀」。
 * 这是防止自进化 scope drift 的硬闸——之前「修 file-size-ratchet 基线」误改了
 * fence-diag / coverage-floor 两个无关文件，正因为没有这层约束。
 * 返回 undefined = 不限制（propose 模式不写文件；demo 交给自由对话）。
 */
export function getWriteScope(mode: string): { allow: string[] } | undefined {
  switch (mode) {
    case 'code':
    case 'auto':
      return { allow: ['eval/'] };
    case 'depth':
    case 'self':
      return { allow: ['tests/'] };
    case 'forge':
      return { allow: ['workspace/tmp/tools/'] };
    default:
      return undefined;
  }
}