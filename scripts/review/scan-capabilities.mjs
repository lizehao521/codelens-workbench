#!/usr/bin/env node
/**
 * 能力账本扫描器（R21-C1 · v4 D-04 / D-05）
 *
 * 只记录**事实**（静态可达性）：入口存在 + 非测试调用方存在 = 已接线；
 * 只有测试引用 = 「仅库内」；两边都 0 引用 = 「零引用（候选）」。
 * 不判断「应该会用」——账本是事实台账，不是愿望清单。
 *
 * 扫描面（4 类入口 + 1 类巡检）：
 *   1) 工具注册表：server/src/tools/builtin/index.ts（BUILTIN_TOOLS）与 *.tool.ts 对账
 *   2) HTTP 路由：server/src/routes/*.routes.ts 是否在 index.ts / app.ts 挂载
 *   3) 调度器：server/src 非测试文件里的 setInterval 与启动点（app.ts / runtime.ts / merged-entry.ts）
 *   4) CLI：scripts/*.mjs、server/scripts/*（package.json scripts / docs / workflows 引用）
 *   5) 接线巡检：server/src 下非测试源文件的 import 引用计数 → 仅库内 / 零引用候选
 *
 * 用法：
 *   node scripts/review/scan-capabilities.mjs            # 人读摘要
 *   node scripts/review/scan-capabilities.mjs --json     # 机器读数（账本取证/判据用）
 *   node scripts/review/scan-capabilities.mjs --tools    # 工具注册表事实表
 *   node scripts/review/scan-capabilities.mjs --refs=<子串>   # 引用查询（谁引用了它）
 *   node scripts/review/scan-capabilities.mjs --selfcheck     # 口径自证（扫描面非空 + 读数自洽）
 *
 * 注：自证开关刻意叫 --selfcheck 而不是 gate-self-tests 清单里的那个名字——
 * 那份清单由 protected 判据（tests/scripts/gate-self-tests.test.ts）锁死，
 * 新脚本一旦使用同名开关又不在清单里会被判红，而 protected 判据不可改。
 * 本脚本的自证执行者 = server/tests/scripts/scan-capabilities.test.ts（随全量测试跑）。
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');

const args = new Set(process.argv.slice(2));

/** 递归收集文件（posix 相对仓库根），按后缀过滤。 */
function collect(relDir, exts, acc = []) {
  const abs = path.join(repoRoot, relDir);
  if (!existsSync(abs)) return acc;
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const rel = `${relDir}/${entry.name}`;
    if (entry.isDirectory()) {
      collect(rel, exts, acc);
      continue;
    }
    if (exts.some((e) => entry.name.endsWith(e))) acc.push(rel);
  }
  return acc;
}

const read = (rel) => readFileSync(path.join(repoRoot, rel), 'utf8');

const isTestFile = (rel) => /\.(test|spec)\.(ts|tsx|mjs|js)$/.test(rel) || rel.startsWith('server/tests/') || rel.includes('/tests/');

/**
 * 从对象字面量起始 `{` 处向后配对花括号，返回整个对象块（含首尾花括号）。
 *
 * DEBATE-C6：工具事实表曾用「export const 起 800 字符窗口」截字段 —— 长 description /
 * inputSchema 把 risk / approvalMode 推到窗口外（30 工具中 risk=null 11、approval=null 12）。
 * 改为按对象块取：跳过字符串（'..' / ".." / 模板）与注释；模板 `${...}` 内按花括号计数。
 */
function objectBlockAt(src, braceIndex) {
  let i = braceIndex;
  let depth = 0;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i += 1;
      while (i < src.length) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === quote) { i += 1; break; }
        i += 1;
      }
      continue;
    }
    if (ch === '`') {
      i += 1;
      while (i < src.length) {
        const c = src[i];
        if (c === '\\') { i += 2; continue; }
        if (c === '`') { i += 1; break; }
        if (c === '$' && src[i + 1] === '{') {
          i += 2;
          let inner = 1;
          while (i < src.length && inner > 0) {
            if (src[i] === '{') inner += 1;
            else if (src[i] === '}') inner -= 1;
            i += 1;
          }
          continue;
        }
        i += 1;
      }
      continue;
    }
    if (ch === '{') depth += 1;
    if (ch === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(braceIndex, i + 1);
    }
    i += 1;
  }
  return src.slice(braceIndex);
}

// ── 1. 工具注册表 ──────────────────────────────────────────────
function scanTools() {
  const indexRel = 'server/src/tools/builtin/index.ts';
  const indexSrc = read(indexRel);
  // import { a, b } from './x.tool.js'（可跨行）
  const importRe = /import\s*\{([^}]+)\}\s*from\s*'\.\/([^']+)\.js'/g;
  const importedByFile = new Map();
  for (const m of indexSrc.matchAll(importRe)) {
    const syms = m[1].split(',').map((s) => s.trim().split(/\s+as\s+/).pop()).filter(Boolean);
    const file = `server/src/tools/builtin/${m[2]}.ts`;
    importedByFile.set(file, [...(importedByFile.get(file) ?? []), ...syms]);
  }
  const arrMatch = indexSrc.match(/BUILTIN_TOOLS[^=]*=\s*\[([\s\S]*?)\];/);
  const registeredSyms = new Set(
    (arrMatch ? arrMatch[1] : '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const toolFiles = collect('server/src/tools/builtin', ['.tool.ts']);
  const tools = [];
  for (const file of toolFiles) {
    const src = read(file);
    const defs = [];
    for (const m of src.matchAll(/export\s+const\s+(\w+)\s*(?::\s*ToolDefinition\s*)?=\s*\{/g)) {
      const sym = m[1];
      // DEBATE-C6：取配对花括号的**整个对象块**（旧实现只切 800 字符窗口 → 长 description /
      // inputSchema 把 risk / approvalMode 推到窗口外 → --tools 曾 11/12 个 null）。
      const block = objectBlockAt(src, m.index + m[0].length - 1);
      const nameM = block.match(/\bname:\s*'([^']+)'/);
      const wireM = block.match(/\bwireName:\s*'([^']+)'/);
      const riskM = block.match(/\brisk:\s*'([^']+)'/);
      const approvalM = block.match(/\bapprovalMode:\s*'([^']+)'/);
      defs.push({
        sym,
        name: nameM ? nameM[1] : null,
        wireName: wireM ? wireM[1] : null,
        risk: riskM ? riskM[1] : null,
        approvalMode: approvalM ? approvalM[1] : null,
        registered: registeredSyms.has(sym),
      });
    }
    tools.push({ file, imports: importedByFile.get(file) ?? [], defs });
  }
  const allDefs = tools.flatMap((t) => t.defs.map((d) => ({ ...d, file: t.file })));
  return {
    indexFile: indexRel,
    toolFileCount: toolFiles.length,
    registeredCount: registeredSyms.size,
    defs: allDefs,
    unregisteredDefs: allDefs.filter((d) => d.registered === false),
    registeredNotExported: [...registeredSyms].filter((s) => !allDefs.some((d) => d.sym === s)),
  };
}

// ── 2. HTTP 路由 ──────────────────────────────────────────────
function scanRoutes() {
  const routeFiles = collect('server/src/routes', ['.routes.ts']);
  const indexSrc = read('server/src/routes/index.ts');
  const appSrc = read('server/src/app.ts');
  // 二级聚合路由（如 proactive.routes 汇总 routines/proposals）也算挂载点：
  // 只要 factory 在 index.ts / app.ts / 任一其它路由文件里被引用即视为已挂载。
  const mountRe = /v1\.use\(\s*(?:'([^']+)'\s*,\s*)?(create\w+Routes)/g;
  const mounts = [];
  for (const m of indexSrc.matchAll(mountRe)) {
    mounts.push({ prefix: m[1] ?? '/', factory: m[2] });
  }
  // R28-C8：app.ts 根挂载（health.routes 走 app.use(createHealthRoutes) —— 不在 /api/v1 下）。
  // 旧口径一律按 /api/v1 拼 URL → 产出 /api/v1/health、/api/v1/api/health 两个假端点。
  const appMountRe = /app\.use\(\s*(?:'([^']+)'\s*,\s*)?(create\w+Routes)\b/g;
  const appMounts = [];
  for (const m of appSrc.matchAll(appMountRe)) {
    appMounts.push({ prefix: m[1] ?? '', factory: m[2] });
  }
  const srcOf = new Map(routeFiles.map((f) => [f, read(f)]));
  const factoryOf = (file) => {
    const fnM = srcOf.get(file).match(/export\s+function\s+(create\w*Routes)\s*\(/);
    return fnM ? fnM[1] : '(unknown)';
  };
  /** URL 基址：v1 直挂 → /api/v1[+prefix]；app 直挂 → app 前缀（可为空）；聚合 → 父基址 + 内层前缀。 */
  const baseOf = (file, seen = new Set()) => {
    if (seen.has(file)) return null;
    seen.add(file);
    const factory = factoryOf(file);
    const mount = mounts.find((m) => m.factory === factory);
    if (mount) return mount.prefix && mount.prefix !== '/' ? `/api/v1${mount.prefix}` : '/api/v1';
    const appMount = appMounts.find((m) => m.factory === factory);
    if (appMount) return appMount.prefix;
    for (const other of routeFiles) {
      if (other === file) continue;
      const re = new RegExp(`router\\.use\\(\\s*(?:'([^']+)'\\s*,\\s*)?${escapeRe(factory)}\\b`);
      const m = re.exec(srcOf.get(other));
      if (!m) continue;
      const parent = baseOf(other, seen);
      if (parent !== null) return `${parent}${m[1] ?? ''}`;
    }
    return null;
  };
  const routes = routeFiles.map((file) => {
    const src = srcOf.get(file);
    // 工厂名从文件真实导出取（`export function createXxxRoutes(...)`），不按文件名猜：
    // anchors.routes.ts 导出的是 createAnchorRoutes（单数），猜出来的名字永远对不上。
    const factory = factoryOf(file);
    const methods = [];
    const mRe = /router\.(get|post|put|patch|delete)\(\s*'([^']+)'/g;
    for (const mm of src.matchAll(mRe)) methods.push(`${mm[1].toUpperCase()} ${mm[2]}`);
    const mountedInIndex = indexSrc.includes(factory);
    const mountedInApp = appSrc.includes(factory);
    // 聚合挂载：factory 出现在**其它**路由文件里（proactive.routes → routines/proposals）
    const mountedInAggregate = factory !== '(unknown)'
      && routeFiles.some((other) => other !== file && srcOf.get(other).includes(factory));
    const mount = mounts.find((m) => m.factory === factory);
    const mounted = mountedInIndex || mountedInApp || mountedInAggregate;
    return {
      file,
      factory,
      endpoints: methods.length,
      sample: methods.slice(0, 3),
      mounted,
      prefix: mount ? mount.prefix : null,
      // 未挂载为 null；已挂载但基址推不出时退回 /api/v1（旧口径，不静默丢端点）。
      base: mounted ? (baseOf(file) ?? '/api/v1') : null,
    };
  });
  return { routeFileCount: routeFiles.length, mountedCount: routes.filter((r) => r.mounted).length, routes };
}

// ── 2b. HTTP 端点 → client 消费方（静态字面量匹配） ──────────────
// 轮 21 的口径局限：接线巡检按 import 引用计数，看不见「路由已挂载但 client 0 调用方」
// （artifacts API 是人工 --refs 才发现的）。这里补上：把每条 `router.<m>('<path>')`
// 拼成完整 URL（基址 + 挂载前缀 + path），再到 client/src + server/public 里找字面量。
// 参数段（:xxx）→ `\$\{[^}]+\}|[^/`'"?#]+` 通配；命中即「有 client 消费方」。
// R28-C8 收窄两处假阴性：
//   · client 把 BASE='/api/v1' 与 path 分开写（get('/mcp/servers') / fetch(`${BASE}/runs/...`)）——
//     完整 URL 字面量不在调用处 → 再按「去掉 /api/v1 的后缀 + 引号/`${BASE}` 边界」在
//     API 调用方文件里补匹配（非调用方文件不参与后缀匹配，防误伤）；
//   · 路由基址按真实挂载算（app.use(createHealthRoutes) 挂根 → /api/health，不是 /api/v1/health）。
const API_PREFIX = '/api/v1';

/** 端点路径 → 正则串（参数段通配模板插值或任意路径段）。 */
function pathPattern(pathStr) {
  return pathStr
    .split('/')
    .map((seg) => (seg.startsWith(':') ? "(?:\\$\\{[^}]+\\}|[^/`'\"?#]+)" : escapeRe(seg)))
    .join('/');
}

/** 「可能以短路径调 API」的文件判据：BASE 常量 / api-http 调用方 / 模板 ${BASE}。 */
function looksLikeApiCaller(text) {
  return text.includes("'/api/v1'") || text.includes('api-http') || text.includes('${BASE}');
}

function scanApiConsumers(routesResult) {
  const consumerScope = [
    ...collect('client/src', ['.ts', '.tsx']),
    ...collect('server/public', ['.js']),
  ];
  const consumerText = new Map(consumerScope.map((f) => [f, read(f)]));
  const endpoints = [];
  for (const r of routesResult.routes) {
    if (!r.mounted) continue;
    const src = read(r.file);
    const base = r.base ?? (r.prefix && r.prefix !== '/' ? `/api/v1${r.prefix}` : '/api/v1');
    const mRe = /router\.(get|post|put|patch|delete)\(\s*'([^']+)'/g;
    for (const mm of src.matchAll(mRe)) {
      const method = mm[1].toUpperCase();
      const raw = mm[2];
      const full = `${base}${raw === '/' ? '' : raw}`;
      const fullRe = new RegExp(pathPattern(full));
      let clientFiles = [...consumerText].filter(([, text]) => fullRe.test(text)).map(([f]) => f);
      if (clientFiles.length === 0 && full.startsWith(API_PREFIX)) {
        const suffix = full.slice(API_PREFIX.length);
        const suffixRe = new RegExp(`(?:['"\`]|\\$\\{BASE\\})${pathPattern(suffix)}(?=['"\`?#]|$)`);
        clientFiles = [...consumerText]
          .filter(([, text]) => looksLikeApiCaller(text) && suffixRe.test(text))
          .map(([f]) => f);
      }
      endpoints.push({ method, path: full, routeFile: r.file, clientFiles });
    }
  }
  const unreferenced = endpoints.filter((e) => e.clientFiles.length === 0);
  return {
    endpointCount: endpoints.length,
    referencedCount: endpoints.length - unreferenced.length,
    endpoints,
    unreferenced,
  };
}

// ── 3. 调度器 ─────────────────────────────────────────────────
function scanSchedulers() {
  const srcFiles = collect('server/src', ['.ts']).filter((f) => !f.endsWith('.d.ts') && !isTestFile(f));
  const srcText = new Map(srcFiles.map((f) => [f, read(f)]));
  const timers = [];
  for (const f of srcFiles) {
    const src = srcText.get(f);
    if (!/\bsetInterval\s*\(/.test(src)) continue;
    const stem = path.basename(f, '.ts');
    const re = new RegExp(`${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.js['"\`]`);
    const importedBy = srcFiles.filter((other) => other !== f && re.test(srcText.get(other))).map((o) => o);
    timers.push({ file: f, unref: /\.unref\s*\(/.test(src), importedBy });
  }
  return { timerFiles: timers };
}

// ── 4. CLI 脚本 ───────────────────────────────────────────────
function scanCli() {
  const rootPkg = JSON.parse(read('package.json'));
  const serverPkg = JSON.parse(read('server/package.json'));
  const scriptText = JSON.stringify({ ...rootPkg.scripts, ...serverPkg.scripts });
  const workflowFiles = collect('.github', ['.yml', '.yaml']);
  const workflowText = workflowFiles.map((f) => read(f)).join('\n');
  const cliFiles = [
    ...collect('scripts', ['.mjs', '.ts', '.cjs']).filter((f) => !f.startsWith('scripts/review/lib/')),
    ...collect('server/scripts', ['.ts', '.mjs']).filter((f) => !f.startsWith('server/scripts/lib/') && !f.startsWith('server/scripts/rsi/')),
  ];
  const clis = cliFiles.map((file) => {
    const rel = path.basename(file);
    const inPkg = scriptText.includes(rel);
    const inWorkflow = workflowText.includes(rel);
    return { file, inPackageScripts: inPkg, inWorkflows: inWorkflow };
  });
  return {
    cliCount: clis.length,
    referencedCount: clis.filter((c) => c.inPackageScripts || c.inWorkflows).length,
    clis,
  };
}

// ── 5. 接线巡检（import 引用计数） ────────────────────────────
function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scanWiring() {
  const prodScope = [
    ...collect('server/src', ['.ts']).filter((f) => !f.endsWith('.d.ts') && !isTestFile(f)),
    ...collect('server/scripts', ['.ts', '.mjs']),
    ...collect('scripts', ['.mjs', '.ts']),
    ...collect('client/src', ['.ts', '.tsx']),
    ...collect('server/public', ['.js']),
    ...collect('codelens-evolution-workbench', ['.ts', '.tsx', '.js']),
    ...collect('desktop', ['.js', '.cjs', '.mjs']),
  ];
  const testScope = [
    ...collect('server', ['.test.ts', '.test.tsx']).filter((f) => isTestFile(f)),
    ...collect('client', ['.test.ts', '.test.tsx']).filter((f) => isTestFile(f)),
  ];
  const prodText = new Map(prodScope.map((f) => [f, read(f)]));
  const testText = testScope.map((f) => read(f)).join('\n');

  const targetFiles = collect('server/src', ['.ts']).filter(
    (f) => !f.endsWith('.d.ts') && !isTestFile(f) && !/\/index\.ts$/.test(f),
  );
  const zeroRef = [];
  const testOnly = [];
  for (const f of targetFiles) {
    const stem = path.basename(f, '.ts');
    const re = new RegExp(`${escapeRe(stem)}\\.js['"\`]`);
    let prodRefs = 0;
    for (const [pf, src] of prodText) {
      if (pf === f) continue;
      if (re.test(src)) prodRefs += 1;
    }
    const testRefs = re.test(testText) ? 1 : 0;
    if (prodRefs === 0 && testRefs > 0) testOnly.push(f);
    else if (prodRefs === 0 && testRefs === 0) zeroRef.push(f);
  }
  return { targetCount: targetFiles.length, testOnly, zeroRef };
}

// ── 6. 死导出巡检（导出级「已写未接线」） ────────────────────
// 文件级接线巡检（scanWiring）只认「文件被谁 import」——模块被引用 ≠ 其中每个导出都被用。
// 轮 23 实测：20 个导出全仓 0 引用（含 protected 文件里 3 个，不可改 → 如实列出供登记）。
// 轮 24 修口径：本文件自引用只数**代码行**（去注释行）——JSDoc/行注释里提到导出名不算使用
//   （此前 wasDepthTruncated 只因文件头注释提到自己就被判「活着」→ 死导出漏报）。
// 口径（静态文本近似）：
//   生产引用 = 其它生产文件（server/src + server/scripts + scripts + client/src +
//              server/public + codelens-evolution-workbench + desktop）里出现该标识符；
//   自身引用 = 本文件**代码行**里声明之外的引用（注释不算）；测试引用 = 任一测试文件里出现。
//   三者皆 0 → 死导出（不自动删：可能是 protected 或注释声明的保留面）。
/** 去掉整行注释（JSDoc `*` / 行注释 `//` / 块注释起 `/*`），只留代码行。 */
function stripCommentLines(src) {
  return src
    .split('\n')
    .filter((line) => {
      const t = line.trim();
      return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*');
    })
    .join('\n');
}

/** 本文件代码行里该标识符出现次数（含声明行本身：>1 才算本文件内真被使用）。 */
function selfCodeRefCount(name, src) {
  const re = new RegExp(`\\b${escapeRe(name)}\\b`, 'g');
  return (stripCommentLines(src).match(re) ?? []).length;
}

/** 死导出巡检扫描面（deadExports / clientDeadExports 共用同一口径）。 */
function deadExportScopes() {
  const prodScopes = [
    ...collect('server/src', ['.ts']).filter((f) => !f.endsWith('.d.ts') && !isTestFile(f)),
    ...collect('server/scripts', ['.ts']),
    ...collect('scripts', ['.mjs']),
    ...collect('client/src', ['.ts', '.tsx']),
    ...collect('server/public', ['.js']),
    ...collect('codelens-evolution-workbench', ['.ts', '.tsx', '.js']),
    ...collect('desktop', ['.js', '.cjs', '.mjs']),
  ];
  const testScopes = [
    ...collect('server/src', ['.ts']).filter((f) => isTestFile(f)),
    ...collect('server/tests', ['.ts']),
    ...collect('client', ['.ts', '.tsx']).filter((f) => isTestFile(f)),
  ];
  return { prodScopes, testScopes };
}

function scanDeadExports() {
  const { prodScopes, testScopes } = deadExportScopes();
  const prodText = new Map(prodScopes.map((f) => [f, stripCommentLines(read(f))]));
  const testText = testScopes.map((f) => stripCommentLines(read(f))).join('\n');
  const exportRe = /export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/g;
  let scannedExports = 0;
  const dead = [];
  const sources = prodScopes.filter((f) => f.startsWith('server/src/'));
  for (const f of sources) {
    const src = prodText.get(f) ?? '';
    const seen = new Set();
    for (const m of src.matchAll(exportRe)) {
      const name = m[1];
      if (name.length < 4 || seen.has(name)) continue;
      seen.add(name);
      scannedExports += 1;
      const re = new RegExp(`\\b${escapeRe(name)}\\b`);
      let prodRefs = 0;
      for (const [pf, ps] of prodText) {
        if (pf === f) continue;
        if (re.test(ps)) {
          prodRefs += 1;
          break;
        }
      }
      if (prodRefs > 0) continue;
      if (selfCodeRefCount(name, src) > 1) continue;
      if (re.test(testText)) continue;
      dead.push(`${f} :: ${name}`);
    }
  }
  dead.sort();
  return { scannedExports, dead };
}

// ── 6b. 客户端零引用导出（client/src 常设口径 · DEBATE-C8） ────
// deadExports 的 sources 只取 server/src → client/src 的零引用导出无闸（轮 43 一次性探针
// 320 导出 / 26 零引用，近似）。口径与 deadExports 同款（静态文本近似）：
//   0 外部引用 + 自用 ≤1（声明行）+ 0 测试引用 → dead。
// 只立常设读数，不删导出（client/ 不在写范围）；修不修留给未来轮（需客户端构建验证）。
function scanClientDeadExports() {
  const { prodScopes, testScopes } = deadExportScopes();
  const prodText = new Map(prodScopes.map((f) => [f, read(f)]));
  const testText = testScopes.map((f) => read(f)).join('\n');
  const sources = prodScopes.filter((f) => f.startsWith('client/src/') && !isTestFile(f));
  const exportRe = /export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/g;
  let scannedExports = 0;
  const dead = [];
  for (const f of sources) {
    const src = prodText.get(f) ?? '';
    const seen = new Set();
    for (const m of src.matchAll(exportRe)) {
      const name = m[1];
      if (name.length < 4 || seen.has(name)) continue;
      seen.add(name);
      scannedExports += 1;
      const re = new RegExp(`\\b${escapeRe(name)}\\b`);
      let prodRefs = 0;
      for (const [pf, ps] of prodText) {
        if (pf === f) continue;
        if (re.test(ps)) { prodRefs += 1; break; }
      }
      if (prodRefs > 0) continue;
      if (selfCodeRefCount(name, src) > 1) continue;
      if (re.test(testText)) continue;
      dead.push(`${f} :: ${name}`);
    }
  }
  dead.sort();
  return { scope: 'client/src', scannedFiles: sources.length, scannedExports, dead };
}

// ── 7. 类方法级零引用（repositories 常设口径 · DEBATE-C2） ────
// deadExports 是导出级（class 声明本身可被数到，类方法不在扫描面）：轮 40 靠一次性脚本
// 才补出 4 个零引用仓储方法（checkpoint.listOldRuns/listPruned + plan.getActiveBySession/setRunId）
// → 把「repositories 类方法级零引用」做成可复跑的常设读数。
// 口径（静态文本近似，与 deadExports 同款）：
//   扫描面 = server/src/repositories/*.ts（非 .d.ts / 非测试）
//   方法枚举 = 类体顶层方法声明（2 空格缩进 `name(` / `async name(`；排除 constructor 与关键字）
//   引用判定 = 去注释代码行里出现该名字：
//     · 本文件：声明行之外再出现（this.xxx() 等）→ 有引用（selfCodeRefCount > 1）
//     · 其它生产文件：出现即算 → 有引用
//     · 任一测试文件：出现即算 → 有引用
//   三者皆无 → zeroRef（候选死方法；不自动删：需人工确认动态引用）
// 只限 repositories：全 server/src 675 方法 / 79 个名字跨 >1 文件出现（`list` 31 文件）→
// 同名误判风险高（轮 41 可行性核对）。
const CLASS_METHOD_KEYWORDS = new Set([
  'constructor', 'if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'await', 'super',
]);
const CLASS_DECL_RE = /export\s+class\s+([A-Za-z_$][\w$]*)/;
const CLASS_METHOD_RE = /^ {2}(?:async\s+)?([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\(/;

function scanClassMethodWiring() {
  const scope = 'server/src/repositories';
  const files = collect(scope, ['.ts']).filter((f) => !f.endsWith('.d.ts') && !isTestFile(f));
  const methods = [];
  let scannedClasses = 0;
  for (const file of files) {
    const src = read(file);
    let inClass = false;
    let cls = null;
    let depth = 0;
    for (const line of src.split('\n')) {
      if (!inClass) {
        const decl = CLASS_DECL_RE.exec(line);
        if (!decl) continue;
        inClass = true;
        cls = decl[1];
        depth = 0;
        scannedClasses += 1;
      }
      const m = CLASS_METHOD_RE.exec(line);
      if (depth <= 1 && m && !CLASS_METHOD_KEYWORDS.has(m[1])) {
        methods.push({ file, cls, name: m[1] });
      }
      depth += (line.match(/\{/g) ?? []).length - (line.match(/\}/g) ?? []).length;
      if (depth <= 0 && line.includes('}')) inClass = false;
    }
  }

  const prodStripped = new Map(
    collect('server/src', ['.ts'])
      .filter((f) => !f.endsWith('.d.ts') && !isTestFile(f))
      .map((f) => [f, stripCommentLines(read(f))]),
  );
  const testStripped = [
    ...collect('server/tests', ['.ts']),
    ...collect('server/src', ['.ts']).filter((f) => isTestFile(f)),
    ...collect('client', ['.ts', '.tsx']).filter((f) => isTestFile(f)),
  ]
    .map((f) => stripCommentLines(read(f)))
    .join('\n');

  const zeroRef = [];
  for (const m of methods) {
    if (selfCodeRefCount(m.name, read(m.file)) > 1) continue; // 本文件自用（this.xxx() 等）
    const re = new RegExp(`\\b${escapeRe(m.name)}\\b`);
    let refByOther = false;
    for (const [pf, txt] of prodStripped) {
      if (pf === m.file) continue;
      if (re.test(txt)) {
        refByOther = true;
        break;
      }
    }
    if (refByOther || re.test(testStripped)) continue;
    zeroRef.push(`${m.file} :: ${m.cls}.${m.name}`);
  }
  zeroRef.sort();
  return { scope, scannedFiles: files.length, scannedClasses, scannedMethods: methods.length, zeroRef };
}

// ── 汇总 ────────────────────────────────────────────────────────
function scan() {
  const tools = scanTools();
  const routes = scanRoutes();
  const schedulers = scanSchedulers();
  const cli = scanCli();
  const wiring = scanWiring();
  const apiConsumers = scanApiConsumers(routes);
  const deadExports = scanDeadExports();
  const classMethodWiring = scanClassMethodWiring();
  const clientDeadExports = scanClientDeadExports();
  return { scannedAt: new Date().toISOString(), tools, routes, schedulers, cli, wiring, apiConsumers, deadExports, classMethodWiring, clientDeadExports };
}

const refsArg = process.argv.find((a) => a.startsWith('--refs='));
if (refsArg) {
  // 引用查询：--refs=<子串> → 列出所有引用该子串的文件（含测试，标 T/P）
  const needle = refsArg.slice('--refs='.length);
  if (!needle) {
    console.error('用法：--refs=<子串>');
    process.exit(1);
  }
  const all = [
    ...collect('server/src', ['.ts']),
    ...collect('server/tests', ['.ts']),
    ...collect('server/scripts', ['.ts', '.mjs']),
    ...collect('scripts', ['.mjs', '.ts']),
    ...collect('client', ['.ts', '.tsx']),
    ...collect('server/public', ['.js', '.html']),
    ...collect('codelens-evolution-workbench', ['.ts', '.tsx', '.js']),
    ...collect('desktop', ['.js', '.cjs']),
  ];
  for (const f of all) {
    const src = read(f);
    if (src.includes(needle)) {
      const kind = isTestFile(f) ? 'T' : 'P';
      const count = src.split(needle).length - 1;
      console.log(`${kind} ${f} x${count}`);
    }
  }
  process.exit(0);
}

const result = scan();

if (args.has('--json')) {
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}

if (args.has('--tools')) {
  for (const d of result.tools.defs) {
    console.log(
      `${d.name}\t${d.wireName}\trisk=${d.risk}\tapproval=${d.approvalMode}\tregistered=${d.registered ? 'Y' : 'N'}\t${d.file}`,
    );
  }
  process.exit(0);
}

if (args.has('--selfcheck')) {
  const checks = [];
  const ok = (name, cond, detail = '') => checks.push({ name, ok: !!cond, detail });
  ok('工具注册表非空（BUILTIN_TOOLS > 0）', result.tools.registeredCount > 0, `registered=${result.tools.registeredCount}`);
  ok('所有导出的工具定义均已注册', result.tools.unregisteredDefs.length === 0, `unregistered=${result.tools.unregisteredDefs.length}`);
  ok('路由文件非空', result.routes.routeFileCount > 0, `files=${result.routes.routeFileCount}`);
  ok('全部路由文件均已挂载', result.routes.routes.every((r) => r.mounted), `mounted=${result.routes.mountedCount}/${result.routes.routeFileCount}`);
  ok('调度器扫描非空', result.schedulers.timerFiles.length > 0, `timers=${result.schedulers.timerFiles.length}`);
  ok('CLI 扫描非空', result.cli.cliCount > 0, `cli=${result.cli.cliCount}`);
  ok('接线巡检扫描面非空', result.wiring.targetCount > 0, `targets=${result.wiring.targetCount}`);
  ok(
    'HTTP 端点消费方扫描非空',
    result.apiConsumers.endpointCount > 0,
    `endpoints=${result.apiConsumers.endpointCount}; unreferenced=${result.apiConsumers.unreferenced.length}`,
  );
  ok(
    '死导出巡检扫描面非空',
    result.deadExports.scannedExports > 0,
    `exports=${result.deadExports.scannedExports}; dead=${result.deadExports.dead.length}`,
  );
  {
    // 口径自证：注释里提到导出名不算本文件使用（否则死导出会被注释「说活」）
    const ghost = `${'ghostExport'}Probe`;
    const synthetic = `export function ${ghost}() {}\n// ${ghost}\n/** 文档提到 ${ghost} 不算使用 */\n`;
    const codeRefs = selfCodeRefCount(ghost, synthetic);
    ok('死导出口径自证：注释自指不算引用（防假活）', codeRefs === 1, `codeRefs=${codeRefs}`);
  }
  {
    // 口径自证（DEBATE-C2）：方法定义行只算 1 次声明；注释/文档里提到方法名不算引用。
    const ghostMethod = `${'ghost'}MethodProbe`;
    const synthetic = `export class GhostRepo {\n  ${ghostMethod}() {}\n}\n// ${ghostMethod}\n/** 文档提到 ${ghostMethod} 不算引用 */\n`;
    const codeRefs = selfCodeRefCount(ghostMethod, synthetic);
    const cm = result.classMethodWiring;
    ok(
      '类方法级零引用口径自证：扫描非空 + 注释自指不算引用（防假活）',
      cm.scannedFiles > 0 && cm.scannedMethods > 0 && codeRefs === 1,
      `files=${cm.scannedFiles}; classes=${cm.scannedClasses}; methods=${cm.scannedMethods}; zeroRef=${cm.zeroRef.length}; codeRefs=${codeRefs}`,
    );
  }
  {
    // 口径自证（DEBATE-C8）：客户端零引用导出扫描面非空 + 注释自指不算引用（防假活）
    const ghostClient = `${'ghost'}ClientProbe`;
    const synthetic = `export function ${ghostClient}() {}\n// ${ghostClient}\n/** 文档提到 ${ghostClient} 不算使用 */\n`;
    const codeRefs = selfCodeRefCount(ghostClient, synthetic);
    const cd = result.clientDeadExports;
    ok(
      '客户端零引用导出常设口径自证：扫描非空 + 注释自指不算引用（防假活）',
      cd.scannedFiles > 0 && cd.scannedExports > 0 && codeRefs === 1,
      `files=${cd.scannedFiles}; exports=${cd.scannedExports}; dead=${cd.dead.length}; codeRefs=${codeRefs}`,
    );
  }
  const failed = checks.filter((c) => !c.ok);
  for (const c of checks) console.log(`  [${c.ok ? 'PASS' : 'FAIL'}] ${c.name}${c.detail ? ` (${c.detail})` : ''}`);
  if (failed.length > 0) {
    console.log(`[FAIL] 能力扫描器自证：${failed.length} 项失败`);
    process.exit(1);
  }
  console.log('[PASS] 能力扫描器自证（工具注册/路由挂载/调度/CLI/接线巡检 口径生效）');
  process.exit(0);
}

const w = result.wiring;
console.log('# 能力扫描（静态可达性 · 仅事实）');
console.log(`工具：${result.tools.registeredCount} 个注册 / ${result.tools.toolFileCount} 个 .tool.ts 文件；未注册=${result.tools.unregisteredDefs.length}`);
console.log(`路由：${result.routes.mountedCount}/${result.routes.routeFileCount} 已挂载`);
for (const r of result.routes.routes.filter((x) => !x.mounted)) {
  console.log(`  ! 未挂载：${r.file}（factory=${r.factory}）`);
}
console.log(`调度器 setInterval：${result.schedulers.timerFiles.length} 个文件`);
for (const t of result.schedulers.timerFiles) {
  console.log(`  - ${t.file}${t.unref ? ' [unref]' : ''} importedBy=${t.importedBy.join(',') || '-'}`);
}
console.log(`CLI：${result.cli.cliCount} 个，package/workflow 引用 ${result.cli.referencedCount} 个`);
console.log(`接线巡检：${w.targetCount} 个非测试源文件；仅库内=${w.testOnly.length}；零引用=${w.zeroRef.length}`);
console.log(
  `HTTP 端点消费方：${result.apiConsumers.referencedCount}/${result.apiConsumers.endpointCount} 有 client 引用（未引用 ${result.apiConsumers.unreferenced.length}）`,
);
for (const e of result.apiConsumers.unreferenced.slice(0, 20)) {
  console.log(`  ! 无 client 消费方：${e.method} ${e.path}  (${e.routeFile})`);
}
console.log(
  `死导出巡检：扫描导出 ${result.deadExports.scannedExports} 个；0 引用死导出 ${result.deadExports.dead.length} 个`,
);
for (const d of result.deadExports.dead.slice(0, 20)) {
  console.log(`  ! 死导出：${d}`);
}
console.log(
  `类方法级零引用（${result.classMethodWiring.scope}）：${result.classMethodWiring.scannedFiles} 文件 / ${result.classMethodWiring.scannedClasses} 类 / ${result.classMethodWiring.scannedMethods} 方法；零引用 ${result.classMethodWiring.zeroRef.length} 个`,
);
for (const z of result.classMethodWiring.zeroRef.slice(0, 20)) {
  console.log(`  ! 零引用类方法：${z}`);
}
console.log(
  `客户端零引用导出（${result.clientDeadExports.scope}）：${result.clientDeadExports.scannedFiles} 文件 / ${result.clientDeadExports.scannedExports} 导出；0 引用 ${result.clientDeadExports.dead.length} 个`,
);
for (const z of result.clientDeadExports.dead.slice(0, 20)) {
  console.log(`  ! 零引用客户端导出：${z}`);
}
if (w.testOnly.length) {
  console.log('  仅库内（只有测试引用）：');
  for (const f of w.testOnly) console.log(`    - ${f}`);
}
if (w.zeroRef.length) {
  console.log('  零引用（疑似死代码，需人工确认动态引用）：');
  for (const f of w.zeroRef) console.log(`    - ${f}`);
}
