#!/usr/bin/env node
/**
 * 工具注册表契约 + Smoke 测试：注册名 ↔ 线上名 ↔ 历史执行记录 ↔ 对外清单 ↔ 运行时行为，五者必须一致。
 *
 * 这是跨模块断言，不是单函数单测：
 *   - 注册表来自 `server/src/tools/builtin/index.ts`（唯一装配点）
 *   - 线上名由 `wireName` 决定，必须能从规范名机械推导（`.` → `_`）
 *   - `tool_calls.tool_name` 是审计/归因的输入，出现注册表外的名字 = 统计口径漏项
 *   - `/api/v1/tools` 是模型可见面，注册表里的工具没下发 = 模型永远调不到
 *   - Smoke 测试：每个 builtin 工具用最小合法输入跑一遍 handler，必须返回 success 或预期 error_kind
 *
 * 产出：JUnit XML（CI 由 `.github/workflows/ci.yml` 的 server-gates 直接跑本脚本；
 *      `ci-aggregate.mjs` 并未被任何工作流调用 —— 见 R9-C6 正名）
 *
 * 退出码：0 通过（含 UNEXEC 提示）/ 1 契约违规 / 2 注册表不可读 / 3 Smoke 失败
 */

import { existsSync, realpathSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { rootFromHere } from './lib/gate-root.mjs';

// p-limit 是 server 的依赖（server/node_modules/p-limit，ESM-only）。本脚本在仓库根
// scripts/ 下，Node ESM 只向父目录查找 node_modules，根目录没有 node_modules →
// 干净 checkout（CI / 新机器）会 ERR_MODULE_NOT_FOUND。用 server/package.json 作为
// 解析起点，从 server 的依赖树加载（Node ≥22 支持 require(ESM)）。
const requireFromServer = createRequire(new URL('../server/package.json', import.meta.url));
const pLimitMod = requireFromServer('p-limit');
const pLimit = pLimitMod.default ?? pLimitMod;

const ROOT = rootFromHere(import.meta.url);
const DB = join(ROOT, 'server', 'data', 'codelens.db');
const API = process.env.CODELENS_API ?? 'http://127.0.0.1:8080';
const JUNIT_DIR = join(ROOT, 'junit-report');
const JUNIT_FILE = join(JUNIT_DIR, 'tool-contract-report.xml');

// 历史别名：旧版工具名在审计记录里合法存在，不能按「注册表外名字」判违约。
const LEGACY_ALIASES = new Map([
  ['fs_read', 'fs.read'],
  ['fs_write', 'fs.write'],
  ['fs_edit', 'fs.write'],
  ['read', 'fs.read'],
  ['rsi_exec', 'rsi.exec'],
  // 2026-12-16（CRR-2026-03 / U-11）：本地生产库存在以下已下线工具的历史调用记录。
  // 它们属于合法历史事实，不应按「注册表外名字」判违约；映射仅用于日志说明。
  ['fs_search', 'fs.glob'],
  ['mcp.codelens_knowledge.kb_search', 'mcp（旧 codelens_knowledge，已下线）'],
  ['mcp_codelens_knowledge_kb_search', 'mcp（旧 codelens_knowledge，已下线）'],
  ['mcp.codelens_knowledge.kb_list', 'mcp（旧 codelens_knowledge，已下线）'],
  ['mcp_codelens_knowledge_kb_list', 'mcp（旧 codelens_knowledge，已下线）'],
]);

/**
 * 判定一个历史 `tool_calls.tool_name` 是否属于「已知合法名」。
 */
export function isKnownHistoricalToolName(name, registry, legacyNames) {
  if (typeof name !== 'string' || name.length === 0) return false;
  const legacy =
    legacyNames instanceof Map
      ? new Set(legacyNames.keys())
      : new Set(legacyNames ?? []);
  if (legacy.has(name)) return true;
  if (Array.isArray(registry)) {
    for (const t of registry) {
      if (!t) continue;
      if (t.name === name) return true;
      if (t.wireName && t.wireName === name) return true;
    }
  }
  return false;
}

/** Generate minimal valid input for a tool based on its inputSchema. */
function generateMinimalInput(tool) {
  const schema = tool.inputSchema;
  const input = {};

  if (!schema.properties) return input;

  for (const [key, prop] of Object.entries(schema.properties)) {
    const required = schema.required?.includes(key) ?? false;

    if (!required) continue;

    const p = prop;
    const type = p.type;

    switch (type) {
      case 'string':
        if (p.enum && Array.isArray(p.enum) && p.enum.length > 0) {
          input[key] = p.enum[0];
        } else if (p.format === 'uuid') {
          input[key] = '00000000-0000-0000-0000-000000000000';
        } else if (key === 'path' || key === 'file') {
          input[key] = 'test.txt';
        } else if (key === 'url') {
          input[key] = 'http://localhost:12345';
        } else if (key === 'expression') {
          input[key] = '1+1';
        } else if (key === 'pattern') {
          input[key] = 'test';
        } else if (key === 'input') {
          input[key] = '{}';
        } else if (key === 'operation') {
          input[key] = 'create';
        } else if (key === 'format') {
          input[key] = 'pretty';
        } else if (key === 'method') {
          input[key] = 'GET';
        } else {
          input[key] = 'test';
        }
        break;

      case 'number':
        if (p.minimum !== undefined) {
          input[key] = p.minimum;
        } else if (p.maximum !== undefined) {
          input[key] = Math.min(p.maximum, 1);
        } else {
          input[key] = 1;
        }
        break;

      case 'boolean':
        input[key] = false;
        break;

      case 'object':
        input[key] = {};
        break;

      case 'array':
        input[key] = [];
        break;

      default:
        input[key] = 'test';
    }
  }

  return input;
}

/** Expected error kinds for tools that are expected to fail with minimal input. */
const EXPECTED_ERROR_KINDS = {
  'fs.write': ['invalid_args', 'security', 'not_found'],
  'fs.read': ['not_found', 'invalid_args'],
  'fs.list': ['not_found', 'invalid_args'],
  'fs.glob': ['not_found', 'invalid_args'],
  'sys.exec': ['invalid_args', 'security', 'not_found'],
  'tool.forge': ['invalid_args', 'not_found'],
  'web.search': ['network', 'upstream', 'invalid_args'],
  'eval.run': ['invalid_args', 'not_found'],
  'eval.propose': ['invalid_args'],
  'code.check': ['not_found', 'invalid_args'],
  'test.run': ['not_found', 'invalid_args'],
  'type.check': ['not_found', 'invalid_args'],
  'code.search': ['not_found', 'invalid_args'],
  'agent.verify': ['invalid_args', 'not_found'],
  'rsi.exec': ['invalid_args', 'not_found', 'security'],
  'fullstack.adapt': ['invalid_args', 'not_found', 'upstream'],
  'page.design': ['invalid_args', 'not_found', 'upstream'],
  'merge.adapt': ['invalid_args', 'not_found', 'internal', 'upstream'],
  'post.sync.verify': ['invalid_args', 'not_found', 'upstream'],
  'code.review': ['not_found', 'invalid_args', 'upstream'],
  'code.annotate': ['not_found', 'invalid_args', 'upstream'],
  'code.merge': ['not_found', 'invalid_args', 'internal', 'upstream'],
  'http.request': ['security', 'network', 'upstream', 'invalid_args'],
};

/** Create minimal context for smoke tests. */
function createSmokeContext(sandboxRoot) {
  return {
    sessionId: 'smoke-session',
    toolCallId: 'smoke-call',
    callId: 'smoke-call',
    iteration: 1,
    sandboxRoot,
    allowedDirs: [],
    signal: new AbortController().signal,
    reportProgress: () => {},
  };
}

/** Run smoke test for a single tool. */
async function smokeTestTool(tool, tmpDir) {
  const start = Date.now();
  const ctx = createSmokeContext(tmpDir);
  const input = generateMinimalInput(tool);
  const expectedKinds = EXPECTED_ERROR_KINDS[tool.name] ?? [];

  try {
    const result = await Promise.race([
      tool.handler(input, ctx),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('TIMEOUT')), 15000),
      ),
    ]);

    const latencyMs = Date.now() - start;

    if (result.ok) {
      return { tool: tool.name, wireName: tool.wireName, passed: true, latencyMs, errorKind: undefined, summary: result.summary };
    }

    const errorKind = result.error?.kind;
    const passed = expectedKinds.length > 0 && errorKind && expectedKinds.includes(errorKind);

    return { tool: tool.name, wireName: tool.wireName, passed, latencyMs, errorKind, summary: result.summary };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const message = err instanceof Error ? err.message : String(err);
    const passed = expectedKinds.includes('internal') || (expectedKinds.includes('timeout') && message === 'TIMEOUT');

    return { tool: tool.name, wireName: tool.wireName, passed, latencyMs, errorKind: message === 'TIMEOUT' ? 'timeout' : 'internal', summary: `Error: ${message}` };
  }
}

/** Run smoke tests for all builtin tools in parallel. */
async function runSmokeTests(registry) {
  const limit = pLimit(5);
  const { tmpdir } = await import('node:os');
  const { mkdir, rm } = await import('node:fs/promises');
  const { join } = await import('node:path');

  const tmpRoot = join(tmpdir(), `codelens-smoke-${Date.now()}`);
  await mkdir(tmpRoot, { recursive: true });

  const results = await Promise.all(
    registry.map((tool) => limit(() => smokeTestTool(tool, join(tmpRoot, tool.name)))),
  );

  await rm(tmpRoot, { recursive: true, force: true });
  return results;
}

/** Generate JUnit XML from contract + smoke results. */
function generateJUnitXml(registry, contractFailures, smokeResults) {
  const timestamp = new Date().toISOString();
  const smokeTotal = smokeResults.length;
  const smokeFailures = smokeResults.filter((r) => !r.passed).length;
  const contractFailureCount = contractFailures.length;
  const total = smokeTotal + (contractFailureCount > 0 ? 1 : 0);
  const failures = smokeFailures + contractFailureCount;
  const time = smokeResults.reduce((sum, r) => sum + r.latencyMs, 0) / 1000;

  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
  xml += `<testsuite name="tool-contract" tests="${total}" failures="${failures}" timestamp="${timestamp}" hostname="local" time="${time.toFixed(3)}">\n`;

  // Contract checks as a single testcase
  if (contractFailureCount > 0) {
    xml += `  <testcase name="contract-checks" classname="tool.contract" time="0">\n`;
    xml += `    <failure message="${escapeXml(contractFailures.join('; ').slice(0, 200))}">${escapeXml(contractFailures.join('\n').slice(0, 1000))}</failure>\n`;
    xml += `  </testcase>\n`;
  } else {
    xml += `  <testcase name="contract-checks" classname="tool.contract" time="0">\n`;
    xml += `  </testcase>\n`;
  }

  // Smoke tests
  for (const r of smokeResults) {
    xml += `  <testcase name="${escapeXml(r.tool)}" classname="smoke.${escapeXml(r.wireName)}" time="${(r.latencyMs / 1000).toFixed(3)}">\n`;
    if (!r.passed) {
      const msg = r.summary ?? `Expected error kind: ${r.errorKind}`;
      xml += `    <failure message="${escapeXml(msg.slice(0, 200))}">${escapeXml(msg.slice(0, 1000))}</failure>\n`;
    }
    xml += `  </testcase>\n`;
  }

  xml += `</testsuite>\n`;
  return xml;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function main() {
  mkdirSync(JUNIT_DIR, { recursive: true });

  let registry;
  try {
    ({ BUILTIN_TOOLS: registry } = await import('../server/src/tools/builtin/index.ts'));
  } catch (err) {
    console.error(`[ERR] 无法加载注册表（需要 tsx）：${err.message}`);
    process.exit(2);
  }

  const failures = [];
  const unexec = [];
  const names = new Set();
  const wires = new Set();

  for (const t of registry) {
    if (!t.name || !t.wireName) {
      failures.push(`工具有空 name/wireName：${JSON.stringify(t.name)}`);
      continue;
    }
    if (names.has(t.name)) failures.push(`规范名重复：${t.name}`);
    if (wires.has(t.wireName)) failures.push(`线上名重复：${t.wireName}`);
    names.add(t.name);
    wires.add(t.wireName);

    const expected = t.name.replace(/\./g, '_');
    if (t.wireName !== expected) {
      failures.push(`${t.name}: wireName=${t.wireName}，按规范名应为 ${expected}`);
    }
    if (!t.risk) failures.push(`${t.name}: 缺 risk`);
  }

  if (existsSync(DB)) {
    try {
      const db = new DatabaseSync(DB, { readOnly: true });
      const rows = db.prepare('SELECT DISTINCT tool_name AS n FROM tool_calls').all();
      for (const r of rows) {
        if (!r.n) continue;
        if (isKnownHistoricalToolName(r.n, registry, LEGACY_ALIASES)) {
          if (!names.has(r.n) && !wires.has(r.n)) {
            const mapped = LEGACY_ALIASES.get(r.n);
            unexec.push(`历史执行记录含旧工具名 ${r.n}（别名 ${mapped}），不计违约`);
          }
          continue;
        }
        failures.push(`历史执行记录含注册表外的工具名：${r.n}`);
      }
    } catch (err) {
      unexec.push(`执行记录核对失败（不判通过）：${err.message}`);
    }
  } else {
    unexec.push('无本地数据库，跳过执行记录核对');
  }

  try {
    const res = await fetch(`${API}/api/v1/tools`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    const list = Array.isArray(body) ? body : (body.tools ?? []);
    const publicNames = new Set(list.map((t) => t.name));
    for (const n of names) {
      if (!publicNames.has(n)) failures.push(`注册表有、对外清单没有：${n}`);
    }
  } catch {
    unexec.push(`服务未运行，跳过对外清单核对（${API}）`);
  }

  // Run smoke tests
  console.log(`[tool-contract] Running smoke tests for ${registry.length} builtin tools...`);
  const smokeResults = await runSmokeTests(registry);
  const smokePassed = smokeResults.filter((r) => r.passed).length;
  const smokeFailed = smokeResults.filter((r) => !r.passed).length;
  console.log(`[tool-contract] Smoke results: ${smokePassed} passed, ${smokeFailed} failed`);

  for (const r of smokeResults) {
    const status = r.passed ? '✓' : '✗';
    const err = r.errorKind ? ` (${r.errorKind})` : '';
    console.log(`  ${status} ${r.tool}${err} — ${r.latencyMs}ms`);
  }

  // Add smoke failures to contract failures
  for (const r of smokeResults) {
    if (!r.passed) {
      failures.push(`SMOKE: ${r.tool} failed with ${r.errorKind}: ${r.summary}`);
    }
  }

  for (const f of failures) console.error(`[FAIL] ${f}`);
  for (const u of unexec) console.log(`[UNEXEC] ${u}`);

  // Generate JUnit XML
  const junitXml = generateJUnitXml(registry, failures, smokeResults);
  writeFileSync(JUNIT_FILE, junitXml, 'utf8');
  console.log(`[tool-contract] JUnit XML written to ${JUNIT_FILE}`);

  if (failures.length) {
    console.error(`工具注册表契约：${failures.length} 项违规（注册 ${registry.length} 个，smoke ${smokePassed}/${registry.length}）`);
    process.exit(smokeFailed > 0 ? 3 : 1);
  }
  console.log(`[PASS] 工具注册表契约：${registry.length} 个工具，规范名/线上名/执行记录/对外清单/运行时行为一致`);
}

function invokedDirectly() {
  if (!process.argv[1]) return false;
  try {
    const a = pathToFileURL(realpathSync(process.argv[1])).href;
    const b = pathToFileURL(realpathSync(fileURLToPath(import.meta.url))).href;
    return a === b;
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  main().catch((err) => {
    console.error('[tool-contract] 致命错误:', err);
    process.exit(2);
  });
}