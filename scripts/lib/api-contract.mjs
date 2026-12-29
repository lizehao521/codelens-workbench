/**
 * 前后端接口契约判定（批次 1.4）。解析器在 api-contract-scan.mjs，词法工具在 api-contract-syntax.mjs。
 *
 * 口径：
 *   · 服务端全路径由 app.ts 的 /api + index.ts 的 /v1 + 各层 .use 前缀 + 路由路径拼成；
 *     `:id` / `:sessionId` / `${expr}` 一律归一为 `:param`（同型路径视为相等）。
 *   · 客户端仅扫 client/src/services 下 get/send/del/delNoBody/patch/put/post/streamPost
 *     helper 调用（第一实参为字面量/模板或 withQuery(...)），拼 BASE 后与服务端全路径按
 *     「方法 + 归一化路径」精确比对。裸 fetch、动态路径不进入 C1/C2 判据（仅在报告列出）。
 *   · SSE 三份清单（AgentEventMap 键 / AgentSSEEventType 字面量 / EVENT_NAMES 数组）按集合两两比对。
 * 判定：
 *   C0 解析完整性（0 路由 / 0 调用 / 清单为空 / 关键文件缺失）→ FAIL（脚本自身故障，不冒充通过）
 *   C1 客户端调用 ⊆ 服务端路由 → 任一条无对应路由即 FAIL（硬判据）
 *   C2 服务端路由无消费者 → WARN（不阻断）
 *   S1 SSE 三清单相等 → 任一不等即 FAIL（硬判据）
 */
import { countRawFetch, parseClientCalls, parseServerRoutes, parseSseLists } from './api-contract-scan.mjs';

const keyOf = (method, pathValue) => `${method} ${pathValue}`;

export function analyze(root) {
  const checks = [];
  const add = (check, status, msg, detail = '') => checks.push({ check, status, msg, detail });

  const server = parseServerRoutes(root);
  const client = parseClientCalls(root);
  const sse = parseSseLists(root);
  const rawFetch = countRawFetch(root);
  const parseErrors = [...server.errors, ...client.errors, ...sse.errors];

  const uniqueRoutes = [];
  const seenRoute = new Set();
  for (const r of server.routes) {
    const k = keyOf(r.method, r.path);
    if (seenRoute.has(k)) continue;
    seenRoute.add(k);
    uniqueRoutes.push(r);
  }
  const routeKeys = new Set(uniqueRoutes.map((r) => keyOf(r.method, r.path)));
  const pathOnlyKeys = new Set(uniqueRoutes.map((r) => r.path));

  // C0 解析完整性
  if (parseErrors.length) {
    add('C0', 'FAIL', `源码解析不完整（${parseErrors.length} 项），结果不可信：`, parseErrors.join('\n'));
  } else {
    add(
      'C0',
      'PASS',
      `解析完整性：服务端路由 ${server.routes.length} 条注册（${uniqueRoutes.length} 条唯一，根前缀 ${server.base}）；客户端 helper 调用 ${client.calls.length} 条；SSE 三清单均已解析`,
    );
  }
  if (client.dynamic.length) {
    add('C0', 'WARN', `客户端有 ${client.dynamic.length} 条动态路径调用未纳入比对（盲区）`, client.dynamic.map((d) => `${d.file}:${d.line} ${d.helper}(${d.raw})`).join('\n'));
  }

  // C1 客户端调用 ⊆ 服务端路由（硬判据）
  const unmatched = [];
  const seenUnmatched = new Set();
  for (const c of client.calls) {
    const ok = c.method === 'UNKNOWN' ? pathOnlyKeys.has(c.path) : routeKeys.has(keyOf(c.method, c.path));
    if (ok) continue;
    const k = keyOf(c.method, c.path);
    if (seenUnmatched.has(k)) continue;
    seenUnmatched.add(k);
    unmatched.push({ method: c.method, path: c.path, file: c.file, line: c.line, rawPath: c.rawPath });
  }
  if (!server.routes.length || !client.calls.length) {
    add('C1', 'FAIL', '客户端调用 ⊆ 服务端路由：无法判定（服务端路由或客户端调用解析为 0 条，视为脚本自身故障）');
  } else if (unmatched.length) {
    add(
      'C1',
      'FAIL',
      `客户端调用 ⊆ 服务端路由：${unmatched.length} 条客户端调用无对应路由（服务端 ${uniqueRoutes.length} 条 / 客户端 ${client.calls.length} 条）`,
      unmatched.map((u) => `${u.method} ${u.path}  ← ${u.file}:${u.line}（模板 ${u.rawPath}）`).join('\n'),
    );
  } else {
    add('C1', 'PASS', `客户端调用 ⊆ 服务端路由：${client.calls.length} 条调用全部命中服务端 ${uniqueRoutes.length} 条唯一路由（0 条无对应路由）`);
  }

  // C2 服务端路由无消费者（WARN，不阻断）
  const consumed = new Set();
  for (const c of client.calls) {
    if (c.method === 'UNKNOWN') consumed.add(`* ${c.path}`);
    consumed.add(keyOf(c.method, c.path));
  }
  const unconsumed = uniqueRoutes.filter((r) => {
    const k = keyOf(r.method, r.path);
    return !consumed.has(k) && !consumed.has(`* ${r.path}`);
  });
  if (server.routes.length && client.calls.length) {
    if (unconsumed.length) {
      add(
        'C2',
        'WARN',
        `服务端路由无消费者：${unconsumed.length} 条（WARN 不阻断，可能由裸 fetch / 运维脚本 / 外部调用消费）`,
        unconsumed.map((r) => `${r.method} ${r.path}  ← ${r.file}:${r.line}`).join('\n'),
      );
    } else {
      add('C2', 'PASS', `服务端 ${uniqueRoutes.length} 条唯一路由在 client/src/services 均有对应 helper 消费者（0 条无消费者）`);
    }
  } else {
    add('C2', 'WARN', '服务端路由无消费者：无法判定（路由或调用为 0 条）');
  }

  // S1 SSE 三清单相等（硬判据）
  const labels = ['服务端 AgentEventMap', '客户端 AgentSSEEventType', '客户端 EVENT_NAMES'];
  const sets = { [labels[0]]: new Set(sse.server), [labels[1]]: new Set(sse.clientType), [labels[2]]: new Set(sse.eventNames) };
  const names = [...sets[labels[0]]].sort();
  const diffs = [];
  for (let i = 0; i < labels.length; i += 1) {
    for (let j = i + 1; j < labels.length; j += 1) {
      const A = sets[labels[i]];
      const B = sets[labels[j]];
      const onlyA = [...A].filter((x) => !B.has(x)).sort();
      const onlyB = [...B].filter((x) => !A.has(x)).sort();
      if (onlyA.length || onlyB.length) {
        diffs.push(`${labels[i]} vs ${labels[j]}：仅在 ${labels[i]} [${onlyA.join(', ')}]；仅在 ${labels[j]} [${onlyB.join(', ')}]`);
      }
    }
  }
  if (!sse.server.length || !sse.clientType.length || !sse.eventNames.length) {
    add('S1', 'FAIL', 'SSE 事件三清单相等：无法判定（有清单解析为 0 个事件名）', sse.errors.join('\n'));
  } else if (diffs.length) {
    add(
      'S1',
      'FAIL',
      `SSE 事件三清单不相等（服务端 ${sets[labels[0]].size} / 类型 ${sets[labels[1]].size} / EVENT_NAMES ${sets[labels[2]].size}）`,
      diffs.join('\n'),
    );
  } else {
    add('S1', 'PASS', `SSE 事件三清单相等：${names.length} 个事件（服务端 AgentEventMap = 客户端 AgentSSEEventType = EVENT_NAMES）`);
  }

  const fails = checks.filter((c) => c.status === 'FAIL');
  const warns = checks.filter((c) => c.status === 'WARN');
  const passes = checks.filter((c) => c.status === 'PASS');
  return {
    ok: fails.length === 0,
    checks,
    summary: { total: checks.length, pass: passes.length, warn: warns.length, fail: fails.length },
    data: {
      serverBase: server.base,
      serverRoutes: { total: server.routes.length, unique: uniqueRoutes.length },
      clientCalls: { total: client.calls.length, dynamicSkipped: client.dynamic.length },
      unmatchedClientCalls: unmatched,
      unconsumedRoutes: unconsumed,
      sse: {
        counts: { server: sse.server.length, clientType: sse.clientType.length, eventNames: sse.eventNames.length },
        names,
      },
      rawFetch,
    },
  };
}
