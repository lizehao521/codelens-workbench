#!/usr/bin/env node
/**
 * 前后端接口契约守护（批次 1.4）· 只读检查。
 * 为什么加：服务端 100+ 路由与客户端 helper 调用分处两端手写，SSE 事件名更是三份手写清单
 * （服务端 AgentEventMap / 客户端 AgentSSEEventType / 客户端 EVENT_NAMES），任一处漂移
 * 在运行期才暴露为 404 / 事件被静默丢弃。本脚本把「调用必须命中路由」「三清单必须相等」机器化。
 *
 * 断言（判定逻辑在 lib/api-contract.mjs）：
 *   C0 解析完整性 —— 路由/调用/SSE 清单解析到 0 条或关键文件缺失 → FAIL（脚本自身故障，不冒充通过）
 *   C1 客户端调用 ⊆ 服务端路由 —— 任一条 helper 调用找不到同方法同型路径 → FAIL（硬判据）
 *   C2 服务端路由无消费者 —— 反向比对，只 WARN 不阻断（可能由裸 fetch / 运维脚本 / 外部调用消费）
 *   S1 SSE 事件三清单相等 —— 两两集合比对，任一不等 → FAIL（硬判据）
 * 退出码：0 无 FAIL；1 存在 FAIL（含解析故障）。
 * 用法：node scripts/check-api-contract.mjs [--json] [--root=<dir>] [--self-test]
 * 盲区（明示，不纳入 C1/C2）：裸 fetch 调用（仅统计数量）、动态拼接路径（仅计数 WARN）、
 *   非 services 目录下的调用、HTTP 方法由运行时变量决定的 send（按 UNKNOWN 放宽为路径匹配）。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from './lib/api-contract.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argRoot = process.argv.find((a) => a.startsWith('--root='));
const ROOT = argRoot ? path.resolve(argRoot.slice('--root='.length)) : path.resolve(HERE, '..');
const json = process.argv.includes('--json');

/** 自证夹具：最小可解析的服务端挂载树 + 客户端 helper 调用 + SSE 三清单（只写临时目录）。 */
const FIXTURE = {
  'server/src/app.ts': [
    "const app = { use: (..._args: unknown[]) => app };",
    "app.use('/api', createApiRouter({}));",
    'export { app };',
    '',
  ].join('\n'),
  'server/src/routes/index.ts': [
    "import { Router } from 'express';",
    "import { createThingRoutes } from './thing.routes.js';",
    'export function createApiRouter() {',
    '  const router = Router();',
    '  const v1 = Router();',
    "  v1.use('/things', createThingRoutes());",
    "  router.use('/v1', v1);",
    '  return router;',
    '}',
    '',
  ].join('\n'),
  'server/src/routes/thing.routes.ts': [
    "import { Router } from 'express';",
    'export function createThingRoutes() {',
    '  const router = Router();',
    "  router.get('/', (_req, res) => res.json({}));",
    "  router.get('/:id', (_req, res) => res.json({}));",
    "  router.post('/:id/run', (_req, res) => res.json({}));",
    "  router.delete('/:id', (_req, res) => res.json({}));",
    '  return router;',
    '}',
    '',
  ].join('\n'),
  'server/src/types/agent-events.ts': [
    'export interface AgentEventMap {',
    '  meta: SseMetaPayload;',
    '  done: SseDonePayload;',
    '  tool_call: SseToolCallPayload;',
    '}',
    '',
  ].join('\n'),
  'client/src/types/index.ts': [
    'export type AgentSSEEventType =',
    "  | 'meta'",
    "  | 'done'",
    "  | 'tool_call';",
    '',
  ].join('\n'),
  'client/src/services/sse-frames.ts': "const EVENT_NAMES: AgentSSEEventType[] = ['meta', 'done', 'tool_call'];\n",
  'client/src/services/api-http.ts': [
    "export const BASE = '/api/v1';",
    'export async function get<T>(path: string): Promise<T> {',
    '  return (await fetch(`${BASE}${path}`)) as unknown as T;',
    '}',
    'export async function send<T>(path: string, _body?: unknown, _method = \'POST\'): Promise<T> {',
    '  return (await fetch(`${BASE}${path}`)) as unknown as T;',
    '}',
    '',
  ].join('\n'),
  'client/src/services/api-things.ts': [
    "import { get, send } from './api-http';",
    "export const listThings = () => get('/things');",
    'export const getThing = (id: string) => get(`/things/${encodeURIComponent(id)}`);',
    'export const runThing = (id: string) => send(`/things/${encodeURIComponent(id)}/run`, {}, \'POST\');',
    'export const removeThing = (id: string) => send(`/things/${encodeURIComponent(id)}`, undefined, \'DELETE\');',
    '',
  ].join('\n'),
};

function writeFixture(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content, 'utf8');
  }
}

/** 内置反证：① 全匹配 → ok；② 注入不存在调用 → 失败且清单含它；③ 改坏 SSE 事件名 → 失败。 */
function runSelfTest() {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'api-contract-selftest-'));
  const results = [];
  const check = (name, ok, detail = '') => results.push({ name, ok: !!ok, detail });
  try {
    writeFixture(tmp, FIXTURE);
    const a = analyze(tmp);
    check(
      '① 路径全匹配 → ok=true 且 0 条无对应路由 / 0 条无消费者',
      a.ok && a.data.unmatchedClientCalls.length === 0 && a.data.unconsumedRoutes.length === 0,
      `summary=${JSON.stringify(a.summary)}`,
    );

    const thingsFile = path.join(tmp, 'client/src/services/api-things.ts');
    const baseThings = readFileSync(thingsFile, 'utf8');
    writeFileSync(thingsFile, `${baseThings}export const ghost = () => get('/things/ghost');\n`, 'utf8');
    const b = analyze(tmp);
    const hit = b.data.unmatchedClientCalls.find((u) => u.path === '/api/v1/things/ghost');
    const c1 = b.checks.find((c) => c.check === 'C1');
    check('② 注入无对应路由的客户端调用 → 失败且清单含它', !b.ok && !!hit && c1.status === 'FAIL', hit ? `${hit.method} ${hit.path}` : '未命中清单');
    writeFileSync(thingsFile, baseThings, 'utf8');

    const typeFile = path.join(tmp, 'client/src/types/index.ts');
    writeFileSync(typeFile, FIXTURE['client/src/types/index.ts'].replace("'tool_call'", "'tool_call_broken'"), 'utf8');
    const c = analyze(tmp);
    const s1 = c.checks.find((x) => x.check === 'S1');
    check('③ 改坏一个 SSE 事件名 → 失败且 S1 FAIL', !c.ok && s1.status === 'FAIL', s1.msg);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  for (const r of results) {
    console.log(`[${r.ok ? 'PASS' : 'FAIL'}] 自证 ${r.name}${r.detail ? `（${r.detail}）` : ''}`);
  }
  const bad = results.filter((r) => !r.ok);
  console.log(`\n${bad.length === 0 ? '自证 PASS' : '自证 FAIL'}：${results.length - bad.length}/${results.length}`);
  return bad.length === 0 ? 0 : 1;
}

function report(result) {
  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  for (const c of result.checks) {
    console.log(`[${c.status}] ${c.check} ${c.msg}`);
    if (c.detail && c.status !== 'PASS') {
      for (const line of c.detail.split('\n')) console.log(`        ${line}`);
    }
  }
  const rf = result.data.rawFetch;
  const rfDetail = rf.files.length ? `：${rf.files.map((f) => `${f.file}×${f.count}`).join('、')}` : '';
  console.log(`[INFO] 已知盲区：裸 fetch ${rf.total} 处（未纳入 C1/C2 判据）${rfDetail}`);
  const s = result.summary;
  console.log(`\n${s.fail === 0 ? 'PASS' : 'FAIL'}：${s.total - s.fail}/${s.total} 项通过（PASS ${s.pass} / WARN ${s.warn} / FAIL ${s.fail}）`);
}

if (process.argv.includes('--self-test')) {
  process.exit(runSelfTest());
}
if (!existsSync(ROOT)) {
  console.error(`[FAIL] --root 指向的目录不存在：${ROOT}`);
  process.exit(1);
}
const result = analyze(ROOT);
report(result);
process.exit(result.ok ? 0 : 1);
