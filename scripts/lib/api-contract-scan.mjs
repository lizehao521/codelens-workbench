/**
 * 接口契约扫描 · 源码解析（批次 1.4）。
 *   parseServerRoutes：routes/index.ts 的 v1 挂载树递归展开（含 app.ts 的 /api 前缀、嵌套 .use）
 *   parseClientCalls ：client/src/services 下 helper 调用的路径模板与 HTTP 方法
 *   parseSseLists    ：SSE 事件三份手写清单
 *   countRawFetch    ：裸 fetch 统计（盲区，仅报告）
 * 口径细节见 scripts/lib/api-contract.mjs 头部注释。
 */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  extractArgs, inRanges, joinPath, lineAt, normalizePath, readText, relPosix, skipBalanced, skipString, stringRanges, stripComments, unquote,
} from './api-contract-syntax.mjs';
// ── 服务端路由 ────────────────────────────────────────────────────────
function resolveRouteModule(fromFile, spec, routesDir) {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [base, base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '/index.ts'), `${base}.ts`];
  for (const c of candidates) {
    if (!existsSync(c)) continue;
    const rel = path.relative(routesDir, c);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
    return c;
  }
  return null;
}
function parseRouteImports(src, file, routesDir) {
  const map = {};
  const re = /import\s+(?:type\s+)?(?:\{([^}]*)\}|(\w+))\s+from\s+['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(src))) {
    const target = resolveRouteModule(file, m[3], routesDir);
    if (!target) continue;
    if (m[1]) {
      for (const part of m[1].split(',')) {
        const seg = part.trim();
        if (!seg) continue;
        const as = seg.split(/\s+as\s+/);
        const local = (as[1] || as[0]).trim();
        if (/^[A-Za-z_$][\w$]*$/.test(local)) map[local] = target;
      }
    } else if (m[2]) map[m[2]] = target;
  }
  return map;
}
/** 解析一次 `.use([prefix,] factory(...))`：返回挂载前缀与目标工厂名（非工厂则 null）。 */
function parseUse(args) {
  if (!args || !args.length) return null;
  const lit = unquote(args[0]);
  const mountPrefix = lit === null ? '/' : lit;
  const targetArg = lit === null ? args[0] : args[1];
  const ident = /^([A-Za-z_$][\w$]*)\s*\(/.exec(String(targetArg ?? '').trim());
  return { mountPrefix, ident: ident ? ident[1] : null };
}
function collectFile(file, prefix, ctx, stack) {
  if (stack.includes(file)) return;
  stack.push(file);
  const src = stripComments(readText(file));
  const ranges = stringRanges(src);
  const imports = parseRouteImports(src, file, ctx.routesDir);
  const fileRel = relPosix(ctx.root, file);
  const routeRe = /\brouter\s*\.\s*(get|post|patch|put|delete)\s*\(\s*(['"`])([^'"`]*)\2/g;
  let m;
  while ((m = routeRe.exec(src))) {
    if (inRanges(ranges, m.index)) continue;
    ctx.routes.push({
      method: m[1].toUpperCase(),
      path: normalizePath(joinPath(prefix, m[3])),
      rawPath: joinPath(prefix, m[3]),
      file: fileRel,
      line: lineAt(src, m.index),
    });
  }
  const useRe = /\b(\w+)\s*\.\s*use\s*\(/g;
  while ((m = useRe.exec(src))) {
    if (inRanges(ranges, m.index)) continue;
    const use = parseUse(extractArgs(src, m.index + m[0].length - 1));
    if (!use || !use.ident || !imports[use.ident]) continue;
    collectFile(imports[use.ident], joinPath(prefix, use.mountPrefix), ctx, stack);
  }
  stack.pop();
}
export function parseServerRoutes(root) {
  const errors = [];
  const routesDir = path.join(root, 'server', 'src', 'routes');
  const indexFile = path.join(routesDir, 'index.ts');
  if (!existsSync(indexFile)) return { routes: [], errors: ['缺少 server/src/routes/index.ts'], base: '/api/v1' };
  const indexSrc = stripComments(readText(indexFile));
  const ranges = stringRanges(indexSrc);
  let appMount = '/api';
  const appFile = path.join(root, 'server', 'src', 'app.ts');
  if (existsSync(appFile)) {
    const am = /app\s*\.\s*use\s*\(\s*['"`]([^'"`]+)['"`]\s*,\s*createApiRouter\s*\(/.exec(stripComments(readText(appFile)));
    if (am) appMount = am[1];
    else errors.push('server/src/app.ts 未找到 app.use(<prefix>, createApiRouter(...))，无法确定路由根前缀');
  } else {
    // 互审 P1：关键文件缺失不得静默回落默认前缀（否则 --root 指到残缺树仍 PASS）
    errors.push('缺少 server/src/app.ts');
  }
  const v1m = /\.\s*use\s*\(\s*['"`]([^'"`]+)['"`]\s*,\s*v1\s*\)/.exec(indexSrc);
  if (!v1m) errors.push('server/src/routes/index.ts 未找到 router.use(<prefix>, v1)，无法确定 v1 挂载前缀');
  const base = joinPath(appMount, v1m ? v1m[1] : '');
  const imports = parseRouteImports(indexSrc, indexFile, routesDir);
  const ctx = { root, routesDir, routes: [] };

  const useRe = /\b(\w+)\s*\.\s*use\s*\(/g;
  let m;
  while ((m = useRe.exec(indexSrc))) {
    if (inRanges(ranges, m.index) || m[1] !== 'v1') continue;
    const use = parseUse(extractArgs(indexSrc, m.index + m[0].length - 1));
    if (!use || !use.ident || !imports[use.ident]) continue;
    collectFile(imports[use.ident], joinPath(base, use.mountPrefix), ctx, [indexFile]);
  }
  if (!ctx.routes.length) errors.push('未解析到任何服务端路由（0 条视为脚本解析失败，不冒充通过）');
  return { routes: ctx.routes, errors, base };
}

// ── 客户端 helper 调用 ────────────────────────────────────────────────

const HELPER_METHOD = { get: 'GET', del: 'DELETE', delNoBody: 'DELETE', patch: 'PATCH', put: 'PUT', post: 'POST', streamPost: 'POST', send: null };
const HELPER_RE = /(?<![\w.$])(get|send|del|delNoBody|patch|put|post|streamPost)\b/g;

function parsePathArg(arg) {
  const a = String(arg ?? '').trim();
  const wq = /^withQuery\s*\(/.exec(a);
  if (wq) {
    const call = extractArgs(a, wq[0].length - 1);
    return call ? parsePathArg(call[0] ?? '') : null;
  }
  const q = a[0];
  if (q !== "'" && q !== '"' && q !== '`') return null;
  const end = skipString(a, 0);
  if (a.slice(end).trim() !== '') return null;
  const inner = a.slice(1, end - 1);
  return { raw: inner, isTemplate: q === '`' && inner.includes('${') };
}

/** 从 helper 名后的 `<...>` 泛型参数跳到调用 '('；不是调用返回 -1。 */
function skipTypeArgs(src, i) {
  if (src[i] === '<') {
    let depth = 0;
    while (i < src.length) {
      if (src[i] === '<') depth += 1;
      else if (src[i] === '>') { depth -= 1; if (depth === 0) { i += 1; break; } }
      i += 1;
    }
  }
  while (/\s/.test(src[i] || '')) i += 1;
  return src[i] === '(' ? i : -1;
}

export function parseClientCalls(root) {
  const errors = [];
  const servicesDir = path.join(root, 'client', 'src', 'services');
  if (!existsSync(servicesDir)) return { calls: [], dynamic: [], errors: ['缺少 client/src/services 目录'], base: '/api/v1' };
  let base = '/api/v1';
  const httpFile = path.join(servicesDir, 'api-http.ts');
  if (existsSync(httpFile)) {
    const bm = /export\s+const\s+BASE\s*=\s*['"`]([^'"`]+)['"`]/.exec(stripComments(readText(httpFile)));
    if (bm) base = bm[1];
    else errors.push('client/src/services/api-http.ts 未解析到 BASE 常量');
  } else {
    errors.push('缺少 client/src/services/api-http.ts（无法确认 BASE 前缀）');
  }
  const files = readdirSync(servicesDir)
    .filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f) && !/\.d\.ts$/.test(f))
    .sort();
  const calls = [];
  const dynamic = [];
  for (const f of files) {
    const src = stripComments(readText(path.join(servicesDir, f)));
    const ranges = stringRanges(src);
    const file = `client/src/services/${f}`;
    HELPER_RE.lastIndex = 0;
    let m;
    while ((m = HELPER_RE.exec(src))) {
      if (inRanges(ranges, m.index)) continue;
      const before = src.slice(Math.max(0, m.index - 32), m.index);
      if (/(?:async\s+)?function\s*\*?\s*$/.test(before)) continue; // 函数定义不是调用
      let i = m.index + m[0].length;
      while (/\s/.test(src[i] || '')) i += 1;
      i = skipTypeArgs(src, i);
      if (i < 0) continue;
      const args = extractArgs(src, i);
      if (!args || !args.length) continue;
      const helper = m[1];
      let method = HELPER_METHOD[helper];
      if (method === null) {
        const rawMethod = String(args[2] ?? '').trim();
        const litMethod = rawMethod ? unquote(rawMethod) : 'POST';
        method = !rawMethod ? 'POST' : litMethod ? litMethod.toUpperCase() : 'UNKNOWN';
      }
      const parsed = parsePathArg(args[0]);
      const line = lineAt(src, m.index);
      if (!parsed) {
        dynamic.push({ helper, method, file, line, raw: String(args[0]).trim().slice(0, 80) });
        continue;
      }
      const norm = normalizePath(parsed.raw, { isTemplate: parsed.isTemplate });
      calls.push({ method, path: normalizePath(joinPath(base, norm)), relPath: norm, rawPath: parsed.raw, helper, file, line });
    }
  }
  if (!calls.length) errors.push('未解析到任何客户端 helper 调用（0 条视为脚本解析失败，不冒充通过）');
  return { calls, dynamic, errors, base };
}

// ── SSE 三清单 ────────────────────────────────────────────────────────

function pickLiterals(text) {
  const names = [];
  const re = /['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(text))) names.push(m[1]);
  return names;
}

export function parseSseLists(root) {
  const errors = [];
  const serverFile = path.join(root, 'server', 'src', 'types', 'agent-events.ts');
  const clientTypeFile = path.join(root, 'client', 'src', 'types', 'index.ts');
  const clientFramesFile = path.join(root, 'client', 'src', 'services', 'sse-frames.ts');

  let server = [];
  if (!existsSync(serverFile)) errors.push('缺少 server/src/types/agent-events.ts');
  else {
    const src = stripComments(readText(serverFile));
    const at = /\binterface\s+AgentEventMap\s*\{/.exec(src);
    if (!at) errors.push('server/src/types/agent-events.ts 未找到 interface AgentEventMap');
    else {
      const open = at.index + at[0].length - 1;
      const body = src.slice(open + 1, skipBalanced(src, open, '{', '}') - 1);
      const re = /^\s*([A-Za-z_$][\w$]*)\s*[?:]/gm;
      let m;
      while ((m = re.exec(body))) server.push(m[1]);
    }
  }

  let clientType = [];
  if (!existsSync(clientTypeFile)) errors.push('缺少 client/src/types/index.ts');
  else {
    const src = stripComments(readText(clientTypeFile));
    const at = /\bexport\s+type\s+AgentSSEEventType\s*=/.exec(src);
    if (!at) errors.push('client/src/types/index.ts 未找到 export type AgentSSEEventType');
    else {
      const rest = src.slice(at.index + at[0].length);
      const semi = rest.indexOf(';');
      clientType = pickLiterals(semi >= 0 ? rest.slice(0, semi) : rest);
    }
  }

  let eventNames = [];
  if (!existsSync(clientFramesFile)) errors.push('缺少 client/src/services/sse-frames.ts');
  else {
    const src = stripComments(readText(clientFramesFile));
    const at = /\bconst\s+EVENT_NAMES\b[^=]*=/.exec(src);
    if (!at) errors.push('client/src/services/sse-frames.ts 未找到 EVENT_NAMES 数组');
    else {
      const open = src.indexOf('[', at.index + at[0].length);
      if (open < 0) errors.push('EVENT_NAMES 缺少数组字面量');
      else eventNames = pickLiterals(src.slice(open + 1, skipBalanced(src, open, '[', ']') - 1));
    }
  }

  if (!server.length) errors.push('AgentEventMap 解析到 0 个事件名');
  if (!clientType.length) errors.push('AgentSSEEventType 解析到 0 个事件名');
  if (!eventNames.length) errors.push('EVENT_NAMES 解析到 0 个事件名');
  return { server, clientType, eventNames, errors };
}

// ── 裸 fetch 统计（盲区，仅供报告） ────────────────────────────────────

function walkTs(dir, out) {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!['node_modules', 'dist', 'coverage', '__tests__'].includes(e.name)) walkTs(abs, out);
    } else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name) && !/\.d\.ts$/.test(e.name)) {
      out.push(abs);
    }
  }
}

export function countRawFetch(root) {
  const files = [];
  let total = 0;
  const list = [];
  walkTs(path.join(root, 'client', 'src'), list);
  for (const abs of list.sort()) {
    const rel = relPosix(root, abs);
    if (rel === 'client/src/services/api-http.ts') continue; // helper 自身的实现，不算裸 fetch
    const count = (stripComments(readText(abs)).match(/(?<![\w.$])fetch\s*\(/g) || []).length;
    if (count > 0) { total += count; files.push({ file: rel, count }); }
  }
  return { total, files };
}
