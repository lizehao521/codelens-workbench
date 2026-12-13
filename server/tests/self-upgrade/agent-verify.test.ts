/**
 * agent.verify 的判据：把「改完必须验」从提示词变成可复核的读数。
 *
 * 三层断言：
 * 1. 声明式计划只认 package.json 的 verify 数组，非法/未声明的脚本名进不来；
 * 2. 真跑一个临时包：通过 → ok=true 且 exitCode=0；失败 → ok=false 且带失败脚本名；
 * 3. 工具已注册、wireName 可从规范名推导，三个包都真的声明了 verify。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BUILTIN_TOOLS } from '../../src/tools/builtin/index.js';
import {
  agentVerifyTool,
  parseVerifyPlan,
  resolvePackageDir,
  summarizeResults,
  type VerifyCheckResult,
} from '../../src/tools/builtin/agent-verify.tool.js';
import type { ToolExecutionContext } from '../../src/types/tool.js';

const roots: string[] = [];

function tempRoot(pkg: Record<string, unknown>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'agent-verify-'));
  roots.push(dir);
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg, null, 2));
  return dir;
}

function ctxFor(sandboxRoot: string): ToolExecutionContext {
  return {
    sessionId: 's',
    toolCallId: 'tc',
    callId: 'c',
    iteration: 1,
    sandboxRoot,
    signal: new AbortController().signal,
    reportProgress: () => undefined,
  };
}

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('parseVerifyPlan：只认声明过的脚本', () => {
  it('正常例：脚本名与 scripts 都存在 → 生成计划', () => {
    const r = parseVerifyPlan({ verify: ['typecheck', 'test'], scripts: { typecheck: 'tsc', test: 'vitest' } });
    expect(r.error).toBeUndefined();
    expect(r.entries.map((e) => e.name)).toEqual(['typecheck', 'test']);
  });

  it('破坏夹具：没写 verify → 拒（不允许工具自己猜命令）', () => {
    expect(parseVerifyPlan({ scripts: { test: 'vitest' } }).error).toContain('没有声明 verify');
  });

  it('破坏夹具：verify 里写了 scripts 不存在的名字 → 拒', () => {
    const r = parseVerifyPlan({ verify: ['unit'], scripts: { test: 'vitest' } });
    expect(r.error).toContain('scripts 里没有');
  });

  it('破坏夹具：脚本名带空格/管道 → 拒（防命令拼接）', () => {
    const r = parseVerifyPlan({ verify: ['test && rm -rf /'], scripts: { test: 'vitest' } });
    expect(r.error).toContain('非法脚本名');
  });
});

describe('resolvePackageDir：只认三个固定包名', () => {
  it('server = 沙箱根；client 取同级 client；root 取父目录', () => {
    const root = tempRoot({ name: 'repo' });
    mkdirSync(path.join(root, 'server'));
    mkdirSync(path.join(root, 'client'));
    writeFileSync(path.join(root, 'client', 'package.json'), '{}');
    writeFileSync(path.join(root, 'server', 'package.json'), '{}');
    expect(resolvePackageDir('server', path.join(root, 'server'))).toBe(path.join(root, 'server'));
    expect(resolvePackageDir('client', path.join(root, 'server'))).toBe(path.join(root, 'client'));
    expect(resolvePackageDir('root', path.join(root, 'server'))).toBe(root);
  });
});

describe('真实读数：退出码决定 ok，不看模型自述', () => {
  it('通过的脚本 → ok=true，exitCode=0', async () => {
    const dir = tempRoot({
      name: 'pass',
      verify: ['ok'],
      scripts: { ok: 'node -e "process.exit(0)"' },
    });
    const out = await agentVerifyTool.handler({}, ctxFor(dir));
    expect(out.ok).toBe(true);
    const data = out.data as { passed: number; checks: Array<{ exitCode: number; passed: boolean }> };
    expect(data.passed).toBe(1);
    expect(data.checks[0]!.exitCode).toBe(0);
    expect(data.checks[0]!.passed).toBe(true);
  });

  it('失败的脚本 → ok=false，点名失败的脚本', async () => {
    const dir = tempRoot({
      name: 'fail',
      verify: ['bad'],
      scripts: { bad: 'node -e "process.exit(3)"' },
    });
    const out = await agentVerifyTool.handler({}, ctxFor(dir));
    expect(out.ok).toBe(false);
    expect(out.error?.code).toBe('VERIFY_FAILED');
    expect(out.summary).toContain('bad');
    expect((out.data as { failed: number }).failed).toBe(1);
  });

  it('部分检查通过、部分因环境不可用跳过 → 整体未完成而非通过', async () => {
    const dir = tempRoot({
      name: 'mixed-skip',
      verify: ['ok', 'skip'],
      scripts: {
        ok: 'node -e "process.exit(0)"',
        skip: 'node -e "process.stdout.write(String.fromCharCode(75,82,83,73,95,82,69,83,85,76,84,61,83,75,73,80))"',
      },
    });
    const out = await agentVerifyTool.handler({}, ctxFor(dir));
    expect(out.ok).toBe(false);
    expect(out.error?.code).toBe('VERIFY_SKIPPED');
    expect(out.summary).toContain('验证未完整');
    expect(out.summary).toContain('通过 1/2');
    expect((out.data as { passed: number; skipped: number }).passed).toBe(1);
    expect((out.data as { passed: number; skipped: number }).skipped).toBe(1);
  });

  it('只跑 checks 指定的脚本；未声明的名字拒收', async () => {
    const dir = tempRoot({
      name: 'select',
      verify: ['ok'],
      scripts: { ok: 'node -e "process.exit(0)"' },
    });
    const only = await agentVerifyTool.handler({ checks: ['ok'] }, ctxFor(dir));
    expect(only.ok).toBe(true);
    const unknown = await agentVerifyTool.handler({ checks: ['nope'] }, ctxFor(dir));
    expect(unknown.ok).toBe(false);
    expect(unknown.error?.code).toBe('CHECK_NOT_DECLARED');
  });
});

describe('注册与声明', () => {
  it('agent.verify 已注册且 wireName 正确', () => {
    const found = BUILTIN_TOOLS.find((t) => t.name === 'agent.verify');
    expect(found?.wireName).toBe('agent_verify');
    expect(found?.inputSchema.properties?.checks).toBeTruthy();
  });

  it('server/client/root 三个 package.json 都声明了 verify，且脚本真实存在', () => {
    const repo = path.resolve(process.cwd(), '..');
    for (const file of [path.join(repo, 'package.json'), path.join(repo, 'server', 'package.json'), path.join(repo, 'client', 'package.json')]) {
      const pkg = JSON.parse(readFileSync(file, 'utf8'));
      const plan = parseVerifyPlan(pkg);
      expect(plan.error, `${file}: ${plan.error ?? ''}`).toBeUndefined();
      expect(plan.entries.length).toBeGreaterThan(0);
    }
  });
});

describe('summarizeResults：每一项都必须真实通过', () => {
  const result = (name: string, overrides: Partial<VerifyCheckResult> = {}): VerifyCheckResult => ({
    name,
    script: 'vitest',
    exitCode: 0,
    passed: true,
    timedOut: false,
    skipped: false,
    durationMs: 1,
    tail: '',
    ...overrides,
  });

  it('所有检查真实通过 → ok=true', () => {
    const summary = summarizeResults([result('typecheck'), result('test')]);
    expect(summary).toMatchObject({ ok: true, passed: 2, failed: 0, skipped: 0, total: 2 });
  });

  it('全部跳过 → ok=false，且不计为通过或失败', () => {
    const summary = summarizeResults([
      result('krsi', { passed: false, skipped: true }),
      result('suite-floor', { passed: false, skipped: true }),
    ]);
    expect(summary).toMatchObject({ ok: false, passed: 0, failed: 0, skipped: 2, total: 2 });
  });

  it('一项通过、另一项跳过 → ok=false', () => {
    const summary = summarizeResults([
      result('typecheck'),
      result('krsi', { passed: false, skipped: true }),
    ]);
    expect(summary).toMatchObject({ ok: false, passed: 1, failed: 0, skipped: 1, total: 2 });
  });

  it('包含失败项 → ok=false 并点名失败项', () => {
    const summary = summarizeResults([
      result('typecheck'),
      result('test', { passed: false, exitCode: 1 }),
    ]);
    expect(summary).toMatchObject({ ok: false, passed: 1, failed: 1, skipped: 0, total: 2 });
    expect(summary.failedChecks).toEqual(['test']);
  });

  it('没有跑任何 check 时 ok=false', () => {
    expect(summarizeResults([])).toMatchObject({ ok: false, passed: 0, failed: 0, skipped: 0, total: 0 });
  });
});
