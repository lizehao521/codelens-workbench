/**
 * 合并入口（/evo、/rsi）回归 —— 覆盖「单入口 8789」新增的路由与安全边界：
 *  1. /evo/api/* 反代到 EVO_API_TARGET（GET 透传查询串、POST 透传 JSON 体）；
 *  2. 推演后端不可达时 /evo/api 返回 502 JSON，不影响主服务；
 *  3. /evo/ 静态托管（产物存在 → 200 推演页；不存在 → 503 带构建提示）；
 *  4. /rsi 无 session 自动跳到最近更新的会话；没有会话时落到静态页；
 *  5. RSI 看板脚本 /rsi-dashboard.js 与本地 ECharts /vendor/echarts.min.js 同源可访问
 *     （CSP 下内联脚本会被拦截，脚本必须外置）；
 *  6. CSP 不再放行任何外部 CDN（纯同源）。
 */

import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';

const EVO_DIST = path.resolve(process.cwd(), '..', 'codelens-evolution-workbench', 'client', 'dist', 'index.html');
const ECHARTS_VENDOR = path.resolve(process.cwd(), 'public', 'vendor', 'echarts.min.js');
const RSI_JS = path.resolve(process.cwd(), 'public', 'rsi-dashboard.js');

let runtime: Runtime;
let server: http.Server;
let base: string;
let tmpRoot: string;
let stub: http.Server | null = null;

async function listen(app: ReturnType<typeof createApp>): Promise<{ server: http.Server; base: string }> {
  const s = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => s.once('listening', resolve));
  return { server: s, base: `http://127.0.0.1:${(s.address() as AddressInfo).port}` };
}

async function startStub(): Promise<{ url: string; calls: Array<{ method: string; url: string; body: string }> }> {
  const calls: Array<{ method: string; url: string; body: string }> = [];
  const s = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      calls.push({ method: req.method ?? '', url: req.url ?? '', body });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ ok: true, seenUrl: req.url, seenMethod: req.method, seenBody: body }));
    });
  });
  s.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => s.once('listening', resolve));
  stub = s;
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, calls };
}

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-entry-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'entry.db') });
});

afterEach(async () => {
  if (server) {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
  if (stub) {
    await new Promise<void>((resolve) => stub!.close(() => resolve()));
    stub = null;
  }
  await runtime.close();
  delete process.env.EVO_API_TARGET;
  rmSync(tmpRoot, { recursive: true, force: true });
});

describe('合并入口 /evo', () => {
  it('GET /evo/api/* 反代到 EVO_API_TARGET 并保留查询串', async () => {
    const upstream = await startStub();
    process.env.EVO_API_TARGET = upstream.url;
    const started = await listen(createApp({ runtime, autoStartModelSync: false }));
    server = started.server;

    const res = await fetch(`${started.base}/evo/api/overview?x=1&y=two`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.seenUrl).toBe('/api/overview?x=1&y=two');
    expect(body.seenMethod).toBe('GET');
  });

  it('POST /evo/api/* 透传 JSON 请求体', async () => {
    const upstream = await startStub();
    process.env.EVO_API_TARGET = upstream.url;
    const started = await listen(createApp({ runtime, autoStartModelSync: false }));
    server = started.server;

    const res = await fetch(`${started.base}/evo/api/ops/parse-verdict`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ file: 'demo.md' }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.seenMethod).toBe('POST');
    expect(body.seenBody).toContain('demo.md');
    expect(upstream.calls[0]?.url).toBe('/api/ops/parse-verdict');
  });

  it('推演后端不可达时返回 502 JSON（不拖垮主服务）', async () => {
    process.env.EVO_API_TARGET = 'http://127.0.0.1:1';
    const started = await listen(createApp({ runtime, autoStartModelSync: false }));
    server = started.server;

    const res = await fetch(`${started.base}/evo/api/overview`);
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error.code).toBe('EVO_API_UNAVAILABLE');

    const home = await fetch(`${started.base}/`);
    expect(home.status).toBe(200);
  });

  it('/evo/ 产物存在时返回推演页，不存在时 503 带构建提示', async () => {
    const started = await listen(createApp({ runtime, autoStartModelSync: false }));
    server = started.server;

    const res = await fetch(`${started.base}/evo/`);
    if (existsSync(EVO_DIST)) {
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('CodeLens 推演工作台');
    } else {
      expect(res.status).toBe(503);
      expect(await res.text()).toContain('推演工作台尚未构建');
    }
  });
});

describe('RSI 看板入口 /rsi', () => {
  it('没有会话时不跳转、返回看板页；有会话时自动跳到最近更新的会话', async () => {
    const started = await listen(createApp({ runtime, autoStartModelSync: false }));
    server = started.server;

    const empty = await fetch(`${started.base}/rsi`, { redirect: 'manual' });
    expect(empty.status).toBe(200);
    expect(await empty.text()).toContain('rsi-dashboard.js');

    const now = Date.now();
    runtime.db.run(
      `INSERT INTO sessions (id, title, provider, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
      ['sess-old', '旧会话', 'custom', 'm', now - 2000, now - 2000],
    );
    runtime.db.run(
      `INSERT INTO sessions (id, title, provider, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
      ['sess-latest', '最新会话', 'custom', 'm', now, now],
    );

    const redirected = await fetch(`${started.base}/rsi`, { redirect: 'manual' });
    expect(redirected.status).toBe(302);
    expect(redirected.headers.get('location')).toBe('/rsi?session=sess-latest');

    // 显式带 session 不再跳转
    const explicit = await fetch(`${started.base}/rsi?session=sess-old`, { redirect: 'manual' });
    expect(explicit.status).toBe(200);
  });

  it('脚本已外置且同源可访问；ECharts 本地化（不依赖 CDN）', async () => {
    const started = await listen(createApp({ runtime, autoStartModelSync: false }));
    server = started.server;

    const html = await (await fetch(`${started.base}/rsi`)).text();
    expect(html).toContain('<script src="/rsi-dashboard.js"></script>');
    expect(html).not.toContain('cdn.jsdelivr.net');
    expect(html).not.toContain('<script>\n');
    expect(html).toContain('src="/vendor/echarts.min.js"');

    const js = await fetch(`${started.base}/rsi-dashboard.js`);
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type') ?? '').toContain('javascript');
    expect(await js.text()).toContain("getElementById('session-title')");

    if (existsSync(RSI_JS) && existsSync(ECHARTS_VENDOR)) {
      const ec = await fetch(`${started.base}/vendor/echarts.min.js`);
      expect(ec.status).toBe(200);
      expect((ec.headers.get('content-type') ?? '')).toContain('javascript');
      // 压缩传输下没有 content-length：按解压后的正文判断是 ECharts 本体
      const text = await ec.text();
      expect(text.length).toBeGreaterThan(100_000);
      expect(text).toContain('echarts');
    }
  });

  it('CSP 纯同源：不再放行任何外部 CDN', async () => {
    const started = await listen(createApp({ runtime, autoStartModelSync: false }));
    server = started.server;

    const res = await fetch(`${started.base}/`);
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('cdn.jsdelivr.net');
    expect(csp).not.toContain('unpkg.com');
    expect(csp).not.toContain('fonts.googleapis.com');
  });
});
