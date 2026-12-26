/**
 * 轮 57 · R57-C4 判据：执行 agent 任务单（`repro-test.mjs --verify --prompt` · 差距 9 续 / 13）。
 *
 * 差距（Qodo agent prompt）：CodeLens 的复检只有人读文本 / 原始 JSON —— 没有面向
 * 执行 agent 的可行动 prompt。Qodo 把「summary + open findings + rules + check status」
 * 打包成一个 prompt，paste 进任意编码 agent 即修；CodeLens 的立场是**诊断/修复分离**
 * （不越权写码），所以只做**只读生成**：still-red 复现判据 + 规则建议（rule.fix）+ 复检命令。
 *
 * 本轮判据钉死：
 *   1) renderAgentPrompt 纯函数：still-red 条目逐条列（rule / file:line / 证据 / 判据 / rule.fix 建议）；
 *   2) 漂移段（drifted）与已不再红段（fixed）单列 —— fixed 不进「待修复」；
 *   3) 复检命令写进 prompt（`repro-test.mjs --verify`）；
 *   4) CLI `--verify --prompt`：stdout 是 prompt（只读：不改 manifest、不新增文件）；
 *      退出码同 --verify（全仍红 0 / 有变化 1）；--json 时 prompt 作为字段；
 *   5) 接线：根 package.json 的 review:repro:prompt。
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

type Entry = { slug: string; state: string; detail: string; rule?: string; file?: string; line?: number | null; symbol?: string; evidence?: string };
type VResult = { ok: boolean; counts: { entries: number; stillRed: number; fixed: number; error: number }; entries: Entry[]; drifted?: Array<{ slug: string; otherLines: number[] }> };
type Mod = { renderAgentPrompt: (r: unknown) => string; verifyManifest: (m: unknown, o?: { root?: string }) => VResult };

const load = async (): Promise<Mod> => (await import(pathToFileURL(libFile).href)) as Mod;
const tmp = (): string => mkdtempSync(path.join(tmpdir(), 'codelens-prompt-'));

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

const synthetic: VResult = {
  ok: false,
  counts: { entries: 3, stillRed: 1, fixed: 2, error: 0 },
  entries: [
    { slug: 's1', state: 'still-red', detail: '仍命中 L2Q-empty-catch @ client/src/App.tsx:27（catch () {}）', rule: 'L2Q-empty-catch', file: 'client/src/App.tsx', line: 27, symbol: '<anonymous>', evidence: 'catch () {}' },
    { slug: 's2', state: 'fixed', detail: '该行不再命中 L2Q-empty-catch', rule: 'L2Q-empty-catch', file: 'client/src/x.ts', line: 3, symbol: 'f', evidence: '' },
    { slug: 's3', state: 'drifted', detail: '该行不再命中 L2Q-empty-catch；但同规则仍命中同文件其他行', rule: 'L2Q-empty-catch', file: 'client/src/y.ts', line: 4, symbol: 'f', evidence: '' },
  ],
  drifted: [{ slug: 's3', otherLines: [9] }],
};

describe('R57-C4 · renderAgentPrompt（纯函数 · 只读任务单）', () => {
  it('still-red 条目逐条列：rule / file:line / 证据 / 判据 / rule.fix 建议 / 复检命令', async () => {
    const { renderAgentPrompt } = await load();
    const text = renderAgentPrompt(synthetic);
    expect(text).toContain('# CodeLens 复现判据 · 执行 agent 任务单');
    expect(text).toContain('待修复（still-red 复现判据 1 条）');
    expect(text).toContain('L2Q-empty-catch');
    expect(text).toContain('client/src/App.tsx:27');
    expect(text).toContain('catch () {}');
    expect(text).toContain('至少记录上下文并重抛'); // rule.fix 透传（只读）
    expect(text).toContain('repro-test.mjs --verify'); // 复检命令
    expect(text).toContain('只读'); // 诊断/修复分离口径
  });

  it('漂移段与已不再红段单列：fixed 不进「待修复」；drifted 带 otherLines', async () => {
    const { renderAgentPrompt } = await load();
    const text = renderAgentPrompt(synthetic);
    expect(text).toContain('疑似行号漂移（1 条');
    expect(text).toContain('L9');
    expect(text).toContain('已不再红（1 条');
    expect(text).toContain('client/src/x.ts:3');
    // 待修复段里只有 still-red（1 条）
    const openSection = text.split('## 疑似行号漂移')[0] ?? '';
    expect(openSection).toContain('client/src/App.tsx:27');
    expect(openSection).not.toContain('client/src/x.ts:3');
  });

  it('全 fixed（无 still-red）→ 待修复 0 条 + （无），不抛错', async () => {
    const { renderAgentPrompt } = await load();
    const text = renderAgentPrompt({ ok: false, counts: { entries: 1, stillRed: 0, fixed: 1, error: 0 }, entries: [synthetic.entries[1]] });
    expect(text).toContain('待修复（still-red 复现判据 0 条）');
    expect(text).toContain('（无）');
  });
});

describe('R57-C4 · CLI --verify --prompt（只读 · 退出码同 --verify）', () => {
  it('全仍红 → exit 0；stdout 是 prompt；只读（manifest 逐字节不变、不新增文件）', async () => {
    const dir = tmp();
    const file = path.join(dir, 'fat.ts');
    writeFileSync(file, fatSource('fat'));
    const mf = path.join(dir, 'manifest.json');
    writeFileSync(mf, JSON.stringify(manifestFor(file)));
    const before = readFileSync(mf, 'utf8');
    const filesBefore = readdirSync(dir).sort().join('|');
    const r = spawnSync(process.execPath, [cliFile, '--verify', '--prompt', '--manifest', mf], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('# CodeLens 复现判据 · 执行 agent 任务单');
    expect(r.stdout).toContain('Q2L-high-cyclomatic');
    expect(r.stdout).toContain('待修复（still-red 复现判据 1 条）');
    expect(readFileSync(mf, 'utf8')).toBe(before);
    expect(readdirSync(dir).sort().join('|')).toBe(filesBefore);
  });

  it('已修好（fixed）→ exit 1；--json 时 prompt 作为字段（counts 同口径）', async () => {
    const dir = tmp();
    const file = path.join(dir, 'fat.ts');
    writeFileSync(file, slimSource('fat'));
    const mf = path.join(dir, 'manifest.json');
    writeFileSync(mf, JSON.stringify(manifestFor(file)));
    const r = spawnSync(process.execPath, [cliFile, '--verify', '--prompt', '--manifest', mf], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('待修复（still-red 复现判据 0 条）');
    const j = spawnSync(process.execPath, [cliFile, '--verify', '--prompt', '--json', '--manifest', mf], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(j.status).toBe(1);
    const out = JSON.parse(j.stdout) as { schema: string; counts: { fixed: number }; prompt: string };
    expect(out.schema).toBe('codelens-repro-verify/v1');
    expect(out.counts.fixed).toBe(1);
    expect(out.prompt).toContain('# CodeLens 复现判据 · 执行 agent 任务单');
  });

  it('接线：根 package.json 注册 review:repro:prompt（--verify --prompt）', async () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    expect(pkg.scripts?.['review:repro:prompt']).toContain('scripts/review/repro-test.mjs');
    expect(pkg.scripts?.['review:repro:prompt']).toContain('--verify');
    expect(pkg.scripts?.['review:repro:prompt']).toContain('--prompt');
  });
});
