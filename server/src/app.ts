/**
 * Application entry: middleware assembly, routes, static hosting, error handling,
 * listen. Assembly only — all wiring lives in runtime.ts.
 */

import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express, { type Express, type Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import { config } from './config/env.js';
import { createApiRouter } from './routes/index.js';
import { createHealthRoutes } from './routes/health.routes.js';
import { requestLogger } from './middlewares/request-log.js';
import { errorHandler, payloadTooLargeHandler, JSON_BODY_LIMIT } from './middlewares/error-handler.js';
import { notFoundHandler } from './middlewares/not-found.js';
import { agentConcurrency } from './middlewares/agent-concurrency.js';
import { rateLimit } from './middlewares/rate-limit.js';
import { createRuntime, type Runtime } from './runtime.js';
import { migrateSchedulerConfig } from './config/scheduler-config.js';
import { AppError, ErrorCode } from './utils/errors.js';
import { recordFatal } from './utils/fatal-stats.js';
import { createPlanController } from './plan-wiring.js';
import { sweepStaleRuns } from './services/agent/stale-run-sweeper.js';

/** Global safety net: prevent uncaught exceptions / unhandled rejections from crashing the process.
 * These are last-resort handlers; proper error handling should happen at the tool/middleware level.
 *
 * 「不退出」是产品决定，但 Node 的语义是：`uncaughtException` 之后进程状态不可信。
 * 不退出就必须把「带毒运行」变成可观测事实——计数落在 utils/fatal-stats.ts，
 * `/api/health` 会把它暴露成 `fatals` 并据此降级，探针才看得见。
 * 旧实现只打一行 console.error，健康面永远 ok。 */
let globalErrorHandlersInstalled = false;

function installGlobalErrorHandlers(): void {
  if (globalErrorHandlersInstalled) return;
  globalErrorHandlersInstalled = true;
  process.on('uncaughtException', (err: Error) => {
    // Do NOT exit — let the process stay alive for ongoing requests.
    // The error will be logged; the specific request that triggered it (if any)
    // should have its own error handling to respond to the client.
    recordFatal('uncaughtException', err);
  });
  process.on('unhandledRejection', (reason: unknown) => {
    // Do NOT exit — same rationale as above.
    recordFatal('unhandledRejection', reason);
  });
}

export interface AppOptions {
  runtime?: Runtime;
  /** Static client build directory override (tests inject a temp dir). */
  clientDistDir?: string;
  /**
   * 是否在 createApp 装配完成后自动启动上游模型同步（先 fetchOnce 一次，再 start 周期调度）。
   * 默认取 config.nodeEnv !== 'test'：桌面嵌入态/生产自动启动，测试态不自动拉取。
   * 桌面嵌入态（desktop/main.cjs 仅调用 createApp）依赖该默认值，否则 MODEL_SOURCE_* 不生效。
   */
  autoStartModelSync?: boolean;
}

const CSP_DIRECTIVES: Record<string, string[]> = {
  'default-src': ["'self'"],
  // 全部资源同源：RSI 看板的 ECharts 已本地化到 /vendor/echarts.min.js（不依赖外网），
  // 因此不再放行任何外部 CDN —— 供应链攻击面为零。
  'script-src': ["'self'"],
  'style-src': ["'self'", "'unsafe-inline'"],
  'img-src': ["'self'", 'data:'],
  'connect-src': ["'self'"],
  'font-src': ["'self'", 'data:'],
};

export function createApp(options: AppOptions = {}): Express {
  installGlobalErrorHandlers();
  const app = express();
  const runtime = options.runtime ?? createRuntime();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(helmet({ contentSecurityPolicy: { directives: CSP_DIRECTIVES } }));

  if (config.allowedOrigins.length > 0) {
    app.use(cors({ origin: config.allowedOrigins, credentials: false }));
  }

  app.use(compression());
  // P2-11: 256kb (was 64kb) so the spec-legal 32000-char message survives
  // body parsing and reaches zod — a 21k-CJK-char message encodes past 64kb.
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.use(payloadTooLargeHandler);
  app.use(requestLogger);

  // Concurrency guard applies to the SSE stream only (per-IP, default 3).
  app.use('/api/v1/agent/stream', agentConcurrency);

  // Rate limiting (P1-5): the limiter shipped fully implemented but was never
  // mounted, leaving every route except the SSE concurrency guard unlimited.
  // Per-IP budgets, configurable; 0 disables a limiter. The recovery endpoint
  // gets its own tighter budget against recovery-code brute force.
  if (config.apiRateLimitPerMin > 0) {
    // D8：健康检查是编排/监控探针，不参与业务限流；否则探针抖动会被误判为 429 故障。
    const apiLimiter = rateLimit(config.apiRateLimitPerMin, 'api');
    app.use('/api', (req, res, next) => {
      if (req.path === '/health') {
        next();
        return;
      }
      apiLimiter(req, res, next);
    });
  }
  if (config.recoveryRateLimitPerMin > 0) {
    app.use('/api/v1/sessions/recover', rateLimit(config.recoveryRateLimitPerMin, 'recovery'));
  }

  // Health endpoint（真实 HealthController：db/sandbox/mcp 探针，不硬编码）
  app.use(createHealthRoutes(runtime.healthController));

  app.use(
    '/api',
    createApiRouter({
      agent: runtime.agentController,
      approvals: runtime.approvalController,
      sessions: runtime.sessionsController,
      artifacts: runtime.artifactsController,
      tools: runtime.toolsController,
      mcp: runtime.mcpController,
      providers: runtime.providersController,
      sandboxPermissions: runtime.sandboxPermissionsController,
      judge: runtime.judgeController,
      policy: runtime.policyController,
      rsi: runtime.rsiController,
      rsiApply: runtime.rsiApplyController,
      rsiVerify: runtime.rsiVerifyController,
      rsiProposals: runtime.rsiProposalsController,
      rsiReflection: runtime.rsiReflectionController,
      capabilities: runtime.capabilitiesController,
      traces: runtime.tracesController,
      skills: runtime.skillsController,
      checkpoints: runtime.checkpointsController,
      sandboxGrants: runtime.sandboxGrantsController,
      runs: runtime.runsController,
      plans: createPlanController(runtime.db),
      plugins: runtime.pluginsController,
      anchors: runtime.anchorController,
      proactive: runtime.proactive,
      db: runtime.db,
    }),
  );

  // ── RSI 旧路径兼容出口 ──
  // 正式归属地已迁到 routes/rsi.routes.ts（/api/v1/rsi/rules、/api/v1/rsi/overview），
  // 装配逻辑在 services/rsi/rsi-overview.service.ts。这里只留一行转发：
  // 两个出口共用同一个 controller 方法，响应体在结构上不可能分叉。
  // 等前端 api.ts 与外部脚本全部迁到 /api/v1 后，这两行即可删除。
  app.get('/api/rsi/rules', (_req, res) => runtime.rsiController.rules(_req, res));
  app.get('/api/rsi/overview', (req, res) => runtime.rsiController.overview(req, res));

  // RSI 看板本地依赖（ECharts）—— 同源托管，离线可用；放在 SPA fallback 之前，
  // 否则 /vendor/*.js 会被主工作台的 index.html 兜底吃掉。
  const rsiVendorDir = path.join(process.cwd(), 'public', 'vendor');
  if (existsSync(rsiVendorDir)) {
    app.use('/vendor', express.static(rsiVendorDir, { index: false, maxAge: '7d' }));
  }

  // RSI 看板静态页面 —— public/ 目录无论在 dist 还是 src 路径都能找到
  app.get('/rsi', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    // 不带 ?session= 时自动跳到最近更新的会话：新用户点 /rsi 不再只看到「session not found」。
    // 库里一个会话都没有时才落到静态页（页面会展示规则契约与空态提示）。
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
    // cwd 在 dev (tsx) 和 build (node dist/app.js) 都是 server 根目录
    const htmlPath = path.join(process.cwd(), 'public', 'rsi-dashboard.html');
    if (existsSync(htmlPath)) { res.sendFile(htmlPath); return; }
    res.status(404).send('rsi dashboard not found at ' + htmlPath);
  });

  // ── 推演工作台合并入口（/evo）──
  // 单一入口：主服务 8789 同时托管推演前端静态产物（Vite base=/evo/），并把 /evo/api/*
  // 反代到推演后端（独立进程 :5174，独立 SQLite）。推演后端未启动时返回 502，不影响主工作台。
  const evoDistDir = path.resolve(process.cwd(), '..', 'codelens-evolution-workbench', 'client', 'dist');
  const evoApiTarget = (process.env.EVO_API_TARGET ?? 'http://127.0.0.1:5174').replace(/\/$/, '');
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
      const upstream = await fetch(`${evoApiTarget}/api${req.url}`, {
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
  if (existsSync(evoDistDir)) {
    app.use('/evo', express.static(evoDistDir, { index: 'index.html', maxAge: 0, setHeaders: cacheImmutableAssets }));
    app.use('/evo', (req: Request, res: Response, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile('index.html', { root: evoDistDir }, (err) => {
        next(err ?? new AppError(ErrorCode.NOT_FOUND, '页面不存在'));
      });
    });
  } else {
    app.get('/evo', (_req, res) => {
      res.status(503).send('推演工作台尚未构建：cd codelens-evolution-workbench/client && npm run build');
    });
  }

  // 404 for API routes (must be after API router, before static/SPA fallback)
  // RSI 看板脚本（同源外部文件）：CSP script-src 'self' 会拦截内联脚本，
  // 旧版把整段 JS 写在 HTML 里 → 脚本根本没执行，看板永远停在「加载中…」。
  app.get('/rsi-dashboard.js', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    const jsPath = path.join(process.cwd(), 'public', 'rsi-dashboard.js');
    if (existsSync(jsPath)) { res.sendFile(jsPath); return; }
    res.status(404).send('rsi dashboard script not found');
  });

  app.use(notFoundHandler);

  const clientDir = options.clientDistDir ?? config.clientDistDir;
  if (existsSync(clientDir)) {
    // P2-12: maxAge 0 by default — the setHeaders callback is now the single
    // cache-policy point (immutable for hashed assets, no-cache otherwise).
    // The old maxAge '1y' froze every non-hashed root file for a year, so a
    // deploy could leave browsers on a stale shell.
    app.use(express.static(clientDir, { index: false, maxAge: 0, setHeaders: cacheImmutableAssets }));
    // SPA history fallback (Express 5: middleware form, not app.get('*')).
    // Serves the app shell for any non-API GET/HEAD so external probes and
    // deep links work regardless of the Accept header.
    app.use((req: Request, res: Response, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path.startsWith('/api/')) return next();
      // P2-12: the shell must revalidate on every load — otherwise a cached
      // index.html keeps pointing at deleted asset hashes (white screen).
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile('index.html', { root: clientDir }, (err) => {
        next(err ?? new AppError(ErrorCode.NOT_FOUND, '页面不存在'));
      });
    });
  }

  app.use(errorHandler);

  // 启动上游模型同步（自动获取模型）。
  // 关键背景：桌面嵌入态（desktop/main.cjs）只调用 createApp()，不会进入本文件底部
  // isMainModule() 的独立服务分支；且服务端被打成 CJS 单文件后 import.meta.url 为空、
  // isMainModule() 恒为 false，导致原先只在 isMainModule() 里的 fetchOnce()/start()
  // 在桌面态从不执行——配置了 MODEL_SOURCE_* 也不会自动拉取模型。
  // 故将启动逻辑上移到 createApp，对所有入口（桌面嵌入态 / 独立服务）生效；
  // 测试态默认不自动拉取，避免用例产生意外网络请求（可用 autoStartModelSync 显式覆盖）。
  const autoStartModelSync = options.autoStartModelSync ?? config.nodeEnv !== 'test';
  if (autoStartModelSync) {
    void runtime.modelSync.fetchOnce().then(() => runtime.modelSync.start());
  }

  return app;
}

/**
 * 注：`parseJsonColumn` / `buildEvalSummary` 已随 RSI 看板读数一起迁到
 * `services/rsi/rsi-overview.service.ts`。它们只服务于 overview 一个响应，
 * 留在入口文件里会让「装配」与「业务」混在一起，也无法单测。
 */

function cacheImmutableAssets(res: Response, filePath: string): void {
  // Vite emits content-hashed filenames under /assets/ — those are safe to
  // freeze. Everything else at the client root (index.html is served by the
  // SPA fallback below, but favicon/manifest/etc. land here) must revalidate,
  // otherwise a stale shell survives a deploy (P2-12).
  if (/[/\\]assets[/\\]/.test(filePath)) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else {
    res.setHeader('Cache-Control', 'no-cache');
  }
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(entry).href;
}

if (isMainModule()) {
  const runtime = createRuntime();
  const app = createApp({ runtime });
  // RSI 自升级循环常驻驱动：非测试环境且未显式关闭时启动固定间隔调度。
  // 调度器实例在 createRuntime() 内已装配为 runtime.scheduler 单例。
  if (config.nodeEnv !== 'test' && process.env.RSI_SCHEDULER_ENABLED !== 'false') {
    void runtime.scheduler.start(migrateSchedulerConfig(runtime.db));
  }
  // 主动型 A（例行任务）60s 心跳：非测试环境且未显式关闭时启动。
  // 表空 / 全 disabled = 零行为（硬闸 3）；与上面 RSI scheduler 完全独立（硬闸 4）。
  // 注意：调度器只读 routines 表 —— 用户不显式创建 routine，这里什么都不会发生。
  if (config.nodeEnv !== 'test' && process.env.ROUTINE_SCHEDULER_ENABLED !== 'false') {
    runtime.proactive.scheduler.start();
  }
  // 陈旧 run 自愈：进程被杀 / 链条僵死会留下永久 running 的 run 与 tool_call。
  // 启动时先结案一次（上次进程的遗留），之后每 5 分钟扫一遍（unref：不拖住进程退出）。
  if (config.nodeEnv !== 'test' && process.env.STALE_RUN_SWEEPER_ENABLED !== 'false') {
    const sweep = (): void => {
      try {
        const swept = sweepStaleRuns(runtime.db);
        if (swept.runs > 0 || swept.toolCalls > 0) {
          console.warn(`[self-heal] 结案陈旧 running：run ${swept.runs} 条、tool_call ${swept.toolCalls} 条`);
        }
      } catch (err) {
        console.warn('[self-heal] 陈旧 run 清理失败:', err instanceof Error ? err.message : err);
      }
    };
    sweep();
    setInterval(sweep, 5 * 60 * 1000).unref();
  }
  const server = app.listen(config.port, config.host, () => {
    // eslint-disable-next-line no-console
    console.log(`codelens-server listening on ${config.host}:${config.port} (${config.nodeEnv})`);
  });
  // 上游模型同步已在 createApp() 内按 nodeEnv 自动启动（fetchOnce + 周期调度）；此处只做退出清理。
  // close() 会先 abort 服务关闭信号：在途 run（含能力探测/上游流）随进程退出一起取消，
  // 不等上游超时。close() 幂等，双信号重复触发安全。
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      void runtime.close().finally(() => {
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 3000).unref();
      });
    });
  }
}
