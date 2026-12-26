/**
 * 轮 58 · R58-C4 判据：执行 agent 任务单闭环元数据（`repro-test.mjs --verify --prompt` · 差距 9 续）。
 *
 * 差距（R57 剩余风险 ⑥）：R57-C4 的 `--verify --prompt` 有 still-red 条目 + rule.fix +
 * 复检命令，但**没有闭环元数据** —— 消费方 / 关闭条件 / 销账路径都得自己推。
 * 本轮补的仍是**只读生成**（不含执行保证）：谁消费、什么时候算关闭、复检怎么读。
 *
 * 本轮判据钉死：
 *   1) renderAgentPrompt 增「闭环（复检元数据）」段：复检命令 / 消费方 / 关闭条件 / 当前读数 / readyToClose；
 *   2) 头部口径增「消费方」「关闭条件」两行；drifted 计入「不再红」但不销账；
 *   3) CLI `--verify` 的 JSON 结果增 `closure`（verifyCommand / consumer / closeWhen / open / fixed /
 *      drifted / error / readyToClose）；
 *   4) `readyToClose` 只看 stillRed==0 && error==0 —— fixed / drifted 仍须人工确认（不自动销账口径不变）；
 *   5) 只读：不改 manifest、不新增文件；退出码同 `--verify`（全仍红 0 / 有 fixed 1 / 错 2）。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const libFile = path.join(repoRoot, 'scripts', 'review', 'lib', 'repro-spec.mjs');
const cliFile = path.join(repoRoot, 'scripts', 'review', 'repro-test.mjs');

type Closure = {
  verifyCommand: string;
  consumer: string;
  closeWhen: string;
  open: number;
  fixed: number;
  drifted: number;
  error: number;
  readyToClose: boolean;
};
type Mod = { renderAgentPrompt: (r: unknown) => string };

const load = async (): Promise<Mod> => (await import(pathToFileURL(libFile).href)) as Mod;
const tmp = (): string => mkdtempSync(path.join(tmpdir(), 'codelens-closure-'));
const runCli = (args: string[]) =>
  spawnSync(process.execPath, [cliFile, ...args], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });

const fatSource = (name: string): string => {
  const body = Array.from({ length: 16 }, (_, i) => `  if (x === ${i}) return ${i};`).join('\n');
  return `export function ${name}(x: number): number {\n${body}\n  return -1;\n}\n`;
};
const slimSource = (name: string): string => `export function ${name}(x: number): number {\n  return x + 1;\n}\n`;
const specFor = (file: string): Record<string, unknown> => ({
  schema: 'codelens-repro/v1',
  rule: 'Q2L-high-cyclomatic',
  file,
  line: 1,
  symbol: 'fat',
  kind: 'metric',
  metric: { name: 'cyclomatic', thresholdKey: 'HIGH_CYCLOMATIC', threshold: 16, op: '<' },
});
const manifestFor = (file: string): unknown => ({
  schema: 'codelens-repro-manifest/v1',
  entries: [{ slug: 's0', spec: specFor(file) }],
});

const synthetic = {
  ok: false,
  counts: { entries: 3, stillRed: 1, fixed: 2, error: 0 },
  entries: [
    { slug: 's1', state: 'still-red', detail: '仍命中', rule: 'L2Q-empty-catch', file: 'client/src/App.tsx', line: 27, symbol: 'f', evidence: 'catch () {}' },
    { slug: 's2', state: 'drifted', detail: '行号漂移', rule: 'L2Q-empty-catch', file: 'client/src/y.ts', line: 4, symbol: 'f', evidence: '' },
    { slug: 's3', state: 'fixed', detail: '不再红', rule: 'L2Q-empty-catch', file: 'client/src/x.ts', line: 3, symbol: 'f', evidence: '' },
  ],
  drifted: [{ slug: 's2', otherLines: [9] }],
};

describe('R58-C4 · renderAgentPrompt 闭环元数据（只读任务单）', () => {
  it('闭环段：复检命令 / 消费方 / 关闭条件 / 当前读数 / readyToClose', async () => {
    const { renderAgentPrompt } = await load();
    const text = renderAgentPrompt(synthetic);
    expect(text).toContain('## 闭环（复检元数据）');
    expect(text).toContain('消费方：execution-agent');
    expect(text).toContain('关闭条件：stillRed == 0 且 error == 0');
    expect(text).toContain('当前读数：stillRed 1 / fixed 2（其中 drifted 1）/ error 0');
    expect(text).toContain('可关闭（readyToClose）：否');
    // 头部口径两行也在（消费方 / 关闭条件）
    expect(text).toContain('消费方：执行 agent（修复方）｜复检方：CodeLens `repro-test.mjs --verify`');
    expect(text).toContain('关闭条件：复检该条目为 `fixed`（且非 `drifted`）');
    expect(text).toContain('drifted');
    expect(text).toContain('不销账');
  });

  it('全仍红 → readyToClose 否；全不再红（无 error）→ readyToClose 是（仍须人工确认销账）', async () => {
    const { renderAgentPrompt } = await load();
    const open = renderAgentPrompt({
      ok: true,
      counts: { entries: 1, stillRed: 1, fixed: 0, error: 0 },
      entries: [synthetic.entries[0]],
    });
    expect(open).toContain('可关闭（readyToClose）：否');
    const closed = renderAgentPrompt({
      ok: false,
      counts: { entries: 1, stillRed: 0, fixed: 1, error: 0 },
      entries: [synthetic.entries[2]],
    });
    expect(closed).toContain('可关闭（readyToClose）：是');
    expect(closed).toContain('fixed 条目经人工确认销账');
  });

  it('error 未清 → readyToClose 否（不把错误算关闭）', async () => {
    const { renderAgentPrompt } = await load();
    const err = renderAgentPrompt({
      ok: false,
      counts: { entries: 1, stillRed: 0, fixed: 0, error: 1 },
      entries: [{ slug: 'e', state: 'error', detail: 'spec 坏了', rule: 'X', file: 'a.ts', line: 1 }],
    });
    expect(err).toContain('可关闭（readyToClose）：否');
  });
});

describe('R58-C4 · CLI --verify JSON closure（只读 · 退出码同 --verify）', () => {
  it('全仍红 → exit 0；closure.readyToClose=false；--prompt --json 含 closure + prompt', async () => {
    const dir = tmp();
    const file = path.join(dir, 'fat.ts');
    writeFileSync(file, fatSource('fat'));
    const mf = path.join(dir, 'manifest.json');
    writeFileSync(mf, JSON.stringify(manifestFor(file)));
    const before = readFileSync(mf, 'utf8');
    const filesBefore = readdirSync(dir).sort().join('|');
    const r = runCli(['--verify', '--prompt', '--json', '--manifest', mf]);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as { closure: Closure; prompt: string };
    expect(out.closure.verifyCommand).toContain('repro-test.mjs --verify');
    expect(out.closure.consumer).toBe('execution-agent');
    expect(out.closure.closeWhen).toContain('stillRed==0');
    expect(out.closure.open).toBe(1);
    expect(out.closure.readyToClose).toBe(false);
    expect(out.prompt).toContain('## 闭环（复检元数据）');
    expect(readFileSync(mf, 'utf8')).toBe(before);
    expect(readdirSync(dir).sort().join('|')).toBe(filesBefore);
  });

  it('已修好（fixed）→ exit 1；closure.readyToClose=true / fixed=1', async () => {
    const dir = tmp();
    const file = path.join(dir, 'fat.ts');
    writeFileSync(file, slimSource('fat'));
    const mf = path.join(dir, 'manifest.json');
    writeFileSync(mf, JSON.stringify(manifestFor(file)));
    const r = runCli(['--verify', '--json', '--manifest', mf]);
    expect(r.status).toBe(1);
    const out = JSON.parse(r.stdout) as { closure: Closure; counts: { fixed: number } };
    expect(out.counts.fixed).toBe(1);
    expect(out.closure.fixed).toBe(1);
    expect(out.closure.open).toBe(0);
    expect(out.closure.readyToClose).toBe(true);
  });

  it('真 manifest `--verify --json` 带 closure 且只读', async () => {
    const real = path.join(repoRoot, 'docs', 'review', 'repro', 'manifest.json');
    const before = readFileSync(real, 'utf8');
    const r = runCli(['--verify', '--json']);
    // 真 manifest 的红绿状态会随清债轮次变化（全仍红 0 / 有 fixed 1）；只拒绝「错 2」。
    expect([0, 1], r.stderr).toContain(r.status);
    const out = JSON.parse(r.stdout) as { closure: Closure; counts: { entries: number; stillRed: number; fixed: number } };
    expect(out.closure.open).toBe(out.counts.stillRed);
    expect(out.closure.fixed).toBe(out.counts.fixed);
    expect(out.closure.drifted).toBe(0);
    expect(out.closure.readyToClose).toBe(out.counts.stillRed === 0);
    expect(readFileSync(real, 'utf8')).toBe(before);
  });
});
