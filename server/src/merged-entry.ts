/**
 * 合并入口挂载（从 app.ts 拆出，遵守行数棘轮 ≤300）：把「单入口 8789」下的
 * 三个附属面装配到主服务上，app.ts 只留一行调用。
 *
 *  - /evo/api/*  → 反代到推演后端（独立进程 :5174，独立 SQLite；EVO_API_TARGET 可覆盖）
 *  - /evo/       → 推演前端静态产物（Vite base=/evo/）+ SPA 回退
 *  - /vendor/*   → RSI 看板本地依赖（ECharts），不依赖外网 CDN
 *  - /rsi        → RSI 看板页（无 ?session= 时自动跳最近更新的会话）
 *  - /rsi-dashboard.js → 看板脚本（CSP script-src 'self' 会拦截内联脚本，必须同源外置）
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type Express, type Request, type Response } from 'express';
import { AppError, ErrorCode } from './utils/errors.js';
import type { Runtime } from './runtime.js';

/** 推演前端产物目录（仓库级相对路径；测试/部署按 cwd=server 解析）。 */
function evoDistDir(): string {
  return path.resolve(process.cwd(), '..', 'codelens-evolution-workbench', 'client', 'dist');
}

function cacheImmutableAssets(res: Response, filePath: string): void {
  if (/[/\\]assets[/\\]/.test(filePath)) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else {
    res.setHeader('Cache-Control', 'no-cache');
  }
}

export function mountMergedEntries(app: Express, runtime: Runtime): void {
  // ── RSI 看板本地依赖（ECharts）── 同源托管，离线可用；放在 SPA fallback 之前，
  // 否则 /vendor/*.js 会被主工作台的 index.html 兜底吃掉。
  const vendorDir = path.join(process.cwd(), 'public', 'vendor');
  if (existsSync(vendorDir)) {
    app.use('/vendor', express.static(vendorDir, { index: false, maxAge: '7d' }));
  }

  // ── RSI 看板页面 ──
  app.get('/rsi', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    // 不带 ?session= 时自动跳到最近更新的会话：新用户点 /rsi 不再只看到「session not found」。
    const hasSession = typeof req.query.session === 'string' && req.query.session.trim() !== '';
    if (!hasSession) {
      try {
        const latest = runtime.db.get<{ id: string }>(
          'SELECT id FROM sessions ORDER BY updated_at DESC LIMIT 1',
        );
        if (latest?.id) {
          res.redirect(302, `/rsi?session=${encodeURIComponent(latest.id)}`);
          return;
        }
      } catch { /* 查询失败仍回落到静态页 */ }
    }
    const htmlPath = path.join(process.cwd(), 'public', 'rsi-dashboard.html');
    if (existsSync(htmlPath)) { res.sendFile(htmlPath); return; }
    res.status(404).send('rsi dashboard not found at ' + htmlPath);
  });

  // ── RSI 看板脚本（同源外部文件）── CSP script-src 'self' 会拦截内联脚本。
  app.get('/rsi-dashboard.js', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    const jsPath = path.join(process.cwd(), 'public', 'rsi-dashboard.js');
    if (existsSync(jsPath)) { res.sendFile(jsPath); return; }
    res.status(404).send('rsi dashboard script not found');
  });

  // ── 推演工作台合并入口（/evo）──
  const distDir = evoDistDir();
  const apiTarget = (process.env.EVO_API_TARGET ?? 'http://127.0.0.1:5174').replace(/\/$/, '');
  app.use('/evo/api', async (req: Request, res: Response) => {
    try {
      const headers: Record<string, string> = {};
      for (const name of ['content-type', 'accept', 'x-workbench-token']) {
        const value = req.headers[name];
        if (typeof value === 'string') headers[name] = value;
      }
      let body: string | undefined;
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.body !== undefined) {
        body = JSON.stringify(req.body);
        headers['content-type'] = 'application/json';
      }
      const upstream = await fetch(`${apiTarget}/api${req.url}`, {
        method: req.method,
        headers,
        body,
        signal: AbortSignal.timeout(30_000),
      });
      res.status(upstream.status);
      const contentType = upstream.headers.get('content-type');
      if (contentType) res.setHeader('content-type', contentType);
      res.setHeader('cache-control', 'no-store');
      res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      res.status(502).json({ error: { code: 'EVO_API_UNAVAILABLE', message: '推演工作台后端未启动（:5174）' } });
    }
  });
  if (existsSync(distDir)) {
    app.use('/evo', express.static(distDir, { index: 'index.html', maxAge: 0, setHeaders: cacheImmutableAssets }));
    app.use('/evo', (req: Request, res: Response, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile('index.html', { root: distDir }, (err) => {
        next(err ?? new AppError(ErrorCode.NOT_FOUND, '页面不存在'));
      });
    });
  } else {
    app.get('/evo', (_req, res) => {
      res.status(503).send('推演工作台尚未构建：cd codelens-evolution-workbench/client && npm run build');
    });
  }
}
