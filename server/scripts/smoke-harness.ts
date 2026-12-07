/**
 * Smoke harness: run minimal valid input through every builtin tool handler.
 * Used by check:tool-contract and per-tool vitest smoke tests.
 */

import { BUILTIN_TOOLS } from '../src/tools/builtin/index.js';
import type { ToolDefinition, ToolExecutionContext, ToolOutcome } from '../src/types/tool.js';
import pLimit from 'p-limit';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdir, rm } from 'node:fs/promises';
import { generateMinimalInput, EXPECTED_ERROR_KINDS } from './smoke-harness-input.js';

export interface SmokeResult {
  tool: string;
  wireName: string;
  passed: boolean;
  latencyMs: number;
  errorKind?: string;
  summary?: string;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/** Minimal context for smoke tests. */
function createSmokeContext(overrides: Partial<ToolExecutionContext> = {}): ToolExecutionContext {
  const sandboxRoot = join(tmpdir(), `codelens-smoke-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  return {
    sessionId: 'smoke-session',
    toolCallId: 'smoke-call',
    callId: 'smoke-call',
    iteration: 1,
    sandboxRoot,
    allowedDirs: [],
    signal: new AbortController().signal,
    reportProgress: () => {},
    ...overrides,
  };
}

/** Run smoke test for a single tool. */
async function smokeTestTool(tool: ToolDefinition): Promise<SmokeResult> {
  const start = Date.now();
  const ctx = createSmokeContext();
  const input = generateMinimalInput(tool);
  const expectedKinds = EXPECTED_ERROR_KINDS[tool.name] ?? [];

  await mkdir(ctx.sandboxRoot, { recursive: true });

  let result: ToolOutcome;
  try {
    result = await Promise.race([
      tool.handler(input, ctx),
      new Promise<ToolOutcome>((_, reject) =>
        setTimeout(() => reject(new Error('TIMEOUT')), 15000),
      ),
    ]);
  } catch (err) {
    const latencyMs = Date.now() - start;
    const message = err instanceof Error ? err.message : String(err);
    const passed = expectedKinds.includes('internal') || (expectedKinds.includes('timeout') && message === 'TIMEOUT');

    await rm(ctx.sandboxRoot, { recursive: true, force: true }).catch(() => {});
    return {
      tool: tool.name,
      wireName: tool.wireName,
      passed,
      latencyMs,
      errorKind: message === 'TIMEOUT' ? 'timeout' : 'internal',
      summary: `Error: ${message}`,
    };
  }

  const latencyMs = Date.now() - start;

  if (result.ok) {
    await rm(ctx.sandboxRoot, { recursive: true, force: true }).catch(() => {});
    return { tool: tool.name, wireName: tool.wireName, passed: true, latencyMs, summary: result.summary };
  }

  const errorKind = result.error?.kind;
  const passed = expectedKinds.length > 0 && errorKind && expectedKinds.includes(errorKind);

  await rm(ctx.sandboxRoot, { recursive: true, force: true }).catch(() => {});
  return { tool: tool.name, wireName: tool.wireName, passed, latencyMs, errorKind, summary: result.summary };
}

/** Run smoke tests for all builtin tools in parallel. */
export async function runSmokeTests(): Promise<SmokeResult[]> {
  const limit = pLimit(5);
  const results = await Promise.all(BUILTIN_TOOLS.map((tool) => limit(() => smokeTestTool(tool))));
  return results;
}

/** Generate JUnit XML from smoke results. */
export function generateJUnitXml(results: SmokeResult[]): string {
  const timestamp = new Date().toISOString();
  const total = results.length;
  const failures = results.filter((r) => !r.passed).length;
  const time = results.reduce((sum, r) => sum + r.latencyMs, 0) / 1000;

  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
  xml += `<testsuite name="smoke-tests" tests="${total}" failures="${failures}" timestamp="${timestamp}" hostname="local" time="${time.toFixed(3)}">\n`;

  for (const r of results) {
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

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Export individual tool smoke test function for vitest. */
export async function smokeTestToolByName(toolName: string): Promise<SmokeResult> {
  const tool = BUILTIN_TOOLS.find((t) => t.name === toolName);
  if (!tool) {
    return { tool: toolName, wireName: '', passed: false, latencyMs: 0, errorKind: 'not_found', summary: `Tool not found in registry: ${toolName}` };
  }
  return smokeTestTool(tool);
}

/** CLI entry point. */
async function main() {
  console.log('[smoke-harness] Starting smoke tests for', BUILTIN_TOOLS.length, 'builtin tools...');

  const results = await runSmokeTests();
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log(`[smoke-harness] Results: ${passed} passed, ${failed} failed`);
  for (const r of results) {
    const status = r.passed ? '✓' : '✗';
    const err = r.errorKind ? ` (${r.errorKind})` : '';
    console.log(`  ${status} ${r.tool}${err} — ${r.latencyMs}ms`);
  }

  const report = { timestamp: new Date().toISOString(), total: results.length, passed, failed, results };
  console.log('\n[smoke-harness] JSON Report:');
  console.log(JSON.stringify(report, null, 2));

  const junitXml = generateJUnitXml(results);
  const junitPath = join(__dirname, '..', '..', 'junit-report', 'smoke-report.xml');
  await mkdir(dirname(junitPath), { recursive: true });
  await import('node:fs/promises').then((fs) => fs.writeFile(junitPath, junitXml, 'utf8'));
  console.log(`[smoke-harness] JUnit XML written to ${junitPath}`);

  process.exit(failed > 0 ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('[smoke-harness] Fatal error:', err);
    process.exit(2);
  });
}