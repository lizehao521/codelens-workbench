/**
 * 轮 55 · R55-C1 判据：finding → 复现判据（repro spec · 对标差距 4）。
 *
 * 差距：cross-review 出 1509 条 finding（rule / file / line / symbol / evidence 机读），
 * 但产出后没有下游消费者 —— 修没修、有没有回潮，没有任何 check 能回答（R53/R54 都靠人
 * 读 md 拍板）。Greptile TREX（沙箱跑 PR 分支）与 Sonar AI CodeFix 给出的「断言来源」
 * 是**失败复现**（先红 → 修复 → 绿），不是 TODO 骨架。
 *
 * 本轮判据钉死：
 *   1) 机读口径：缺 rule / file / line（或 line 非正整数）→ 拒绝（not-machine-readable）；
 *   2) 模板：度量族 4 条 → kind='metric'（阈值 = 引擎 THRESHOLDS 同源常量）；
 *      其余单文件规则 → kind='rule-hit'；项目级综合规则 → unsupported-rule；
 *   3) 先红后绿：夹具 finding → RED；夹具「修复版」→ GREEN（测试内双跑）；
 *   4) 不污染 rsi-tick：out-dir 落 server/candidates → 拒绝（exit 2）；产物后缀
 *      .repro.mjs / manifest.json（永不 .spec.json）；
 *   5) 接线：根 package.json 的 review:repro。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const libFile = path.join(repoRoot, 'scripts', 'review', 'lib', 'repro-spec.mjs');
const cliFile = path.join(repoRoot, 'scripts', 'review', 'repro-test.mjs');
const rulesFile = path.join(repoRoot, 'scripts', 'review', 'rules', 'quality-to-logic.mjs');

type Finding = { rule: string; severity?: string; file: string; line: number; symbol?: string; evidence?: string };
type Spec = {
  schema: string;
  rule: string;
  severity: string;
  file: string;
  line: number;
  symbol: string;
  evidence: string;
  kind: string;
  metric?: { name: string; thresholdKey: string; threshold: number; op: string };
  claim: string;
};
type Mod = {
  SCHEMA: string;
  METRIC_TEMPLATES: Record<string, { metric: string; thresholdKey: string }>;
  buildReproSpec: (f: Finding) => { ok: boolean; spec?: Spec; reason?: string };
  runReproSpec: (s: Spec, opts?: { root?: string }) => { ok: boolean; kind: string; detail: string; value?: number };
  checkTemplates: () => { ok: boolean; problems: string[]; metric: number; ruleHit: number; unsupported: number };
};

const load = async (): Promise<Mod> => (await import(pathToFileURL(libFile).href)) as Mod;
const tmp = (): string => mkdtempSync(path.join(tmpdir(), 'codelens-repro-'));

/** 圈复杂度 17（≥ 16）的夹具函数：16 个 if。 */
const fatSource = (name: string): string => {
  const body = Array.from({ length: 16 }, (_, i) => `  if (x === ${i}) return ${i};`).join('\n');
  return `export function ${name}(x: number): number {\n${body}\n  return -1;\n}\n`;
};

describe('R55-C1 · 机读口径（只对可机读 finding 生成）', () => {
  it('缺 rule / file / 非正整数 line 一律拒绝；齐全才 ok', async () => {
    const { buildReproSpec } = await load();
    expect(buildReproSpec({ rule: '', file: 'a.ts', line: 1 }).reason).toBe('not-machine-readable');
    expect(buildReproSpec({ rule: 'L2Q-empty-catch', file: '', line: 1 }).reason).toBe('not-machine-readable');
    expect(buildReproSpec({ rule: 'L2Q-empty-catch', file: 'a.ts', line: 0 }).reason).toBe('not-machine-readable');
    expect(buildReproSpec({ rule: 'L2Q-empty-catch', file: 'a.ts', line: 2.5 }).reason).toBe('not-machine-readable');
    const r = buildReproSpec({ rule: 'L2Q-empty-catch', file: 'a.ts', line: 3, symbol: 'f' });
    expect(r.ok).toBe(true);
    expect(r.spec?.schema).toBe('codelens-repro/v1');
    expect(r.spec?.kind).toBe('rule-hit');
  });
});

describe('R55-C1 · 断言模板（同源阈值 + 项目级不支持）', () => {
  it('度量族 4 条 → kind=metric，阈值与引擎 THRESHOLDS 同源', async () => {
    const { buildReproSpec } = await load();
    const th = (await import(pathToFileURL(rulesFile).href)) as { THRESHOLDS: Record<string, number> };
    const cases: Array<[string, string, string]> = [
      ['Q2L-high-cyclomatic', 'cyclomatic', 'HIGH_CYCLOMATIC'],
      ['Q2L-deep-nesting', 'maxDepth', 'DEEP_NESTING'],
      ['Q2L-long-function', 'lineCount', 'LONG_FUNCTION'],
      ['Q2L-many-params', 'paramCount', 'MANY_PARAMS'],
    ];
    for (const [rule, metricName, key] of cases) {
      const spec = buildReproSpec({ rule, file: 'a.ts', line: 1, symbol: 'f' }).spec;
      expect(spec?.kind).toBe('metric');
      expect(spec?.metric?.name).toBe(metricName);
      expect(spec?.metric?.thresholdKey).toBe(key);
      expect(spec?.metric?.threshold).toBe(th.THRESHOLDS[key]);
    }
  });

  it('项目级综合规则 → unsupported-rule；未知规则同样拒绝（不假装有判据）', async () => {
    const { buildReproSpec } = await load();
    expect(buildReproSpec({ rule: 'X2L-cross-hotspot', file: 'a.ts', line: 1 }).reason).toBe('unsupported-rule');
    expect(buildReproSpec({ rule: 'Q2L-import-cycle', file: 'a.ts', line: 1 }).reason).toBe('unsupported-rule');
    expect(buildReproSpec({ rule: 'NOPE-rule', file: 'a.ts', line: 1 }).reason).toBe('unsupported-rule');
  });

  it('--check 口径：模板阈值 == 引擎阈值（4 度量 / 25 规则命中 / 2 不支持）', async () => {
    const mod = await load();
    const r = mod.checkTemplates();
    expect(r.problems).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.metric).toBe(4);
    expect(r.ruleHit).toBe(25);
    expect(r.unsupported).toBe(2);
  });
});

describe('R55-C1 · 先红后绿（断言来源 = 失败复现）', () => {
  it('度量族：圈复杂度 17 的夹具先 RED，改成小函数后 GREEN', async () => {
    const { buildReproSpec, runReproSpec } = await load();
    const fixture = path.join(tmp(), 'fat.ts');
    writeFileSync(fixture, fatSource('fat'));
    const built = buildReproSpec({ rule: 'Q2L-high-cyclomatic', file: fixture, line: 1, symbol: 'fat' });
    expect(built.ok).toBe(true);
    const red = runReproSpec(built.spec as Spec, { root: repoRoot });
    expect(red.ok).toBe(false);
    expect(red.value ?? 0).toBeGreaterThanOrEqual(16);
    writeFileSync(fixture, 'export function fat(x: number): number {\n  return x + 1;\n}\n');
    const green = runReproSpec(built.spec as Spec, { root: repoRoot });
    expect(green.ok).toBe(true);
  });

  it('规则命中族：空 catch 先 RED，补上日志后 GREEN', async () => {
    const { buildReproSpec, runReproSpec } = await load();
    const fixture = path.join(tmp(), 'swallow.ts');
    writeFileSync(fixture, 'export function f(): number {\n  try {\n    return 1;\n  } catch (e) {\n  }\n}\n');
    const built = buildReproSpec({ rule: 'L2Q-empty-catch', file: fixture, line: 4, symbol: 'f' });
    expect(built.ok).toBe(true);
    expect(runReproSpec(built.spec as Spec, { root: repoRoot }).ok).toBe(false);
    writeFileSync(fixture, 'export function f(): number {\n  try {\n    return 1;\n  } catch (e) {\n    console.error(e);\n  }\n}\n');
    expect(runReproSpec(built.spec as Spec, { root: repoRoot }).ok).toBe(true);
  });
});

describe('R55-C1 · CLI 与护栏（不污染 rsi-tick）', () => {
  it('--report … --run：只生成机读 finding，产物是 .repro.mjs + manifest，[RED] 确认', () => {
    const dir = tmp();
    const fixture = path.join(dir, 'fat.ts');
    writeFileSync(fixture, fatSource('fat'));
    const report = path.join(dir, 'report.json');
    writeFileSync(
      report,
      JSON.stringify({
        findings: [
          { rule: 'Q2L-high-cyclomatic', severity: 'P2', file: fixture, line: 1, symbol: 'fat', evidence: 'cyclomatic=17' },
          { rule: 'X2L-cross-hotspot', severity: 'P1', file: fixture, line: 1, symbol: 'fat' },
          { rule: 'L2Q-empty-catch', severity: 'P1', file: fixture, line: 0 },
        ],
      }),
    );
    const outDir = path.join(dir, 'repro');
    const r = spawnSync(process.execPath, [cliFile, '--report', report, '--out-dir', outDir, '--run', '--json'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 120_000,
      env: { ...process.env, CODELENS_REPO_ROOT: repoRoot },
    });
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as { entries: Array<{ state: string; spec: Spec }>; counts: Record<string, number> };
    expect(out.entries.length).toBe(1);
    expect(out.entries[0]?.state).toBe('red');
    expect(out.counts.skipped).toBe(1);
    expect(out.counts.notMachineReadable).toBe(1);
    expect(existsSync(path.join(outDir, 'manifest.json'))).toBe(true);
    const manifest = JSON.parse(readFileSync(path.join(outDir, 'manifest.json'), 'utf8')) as { entries: unknown[] };
    expect(manifest.entries.length).toBe(1);
    for (const f of readdirSync(outDir)) expect(f.endsWith('.spec.json')).toBe(false);
  });

  it('out-dir 落 server/candidates → 拒绝（exit 2），一个文件都不写', () => {
    const dir = tmp();
    const fixture = path.join(dir, 'fat.ts');
    writeFileSync(fixture, fatSource('fat'));
    const report = path.join(dir, 'report.json');
    writeFileSync(
      report,
      JSON.stringify({ findings: [{ rule: 'Q2L-high-cyclomatic', severity: 'P2', file: fixture, line: 1, symbol: 'fat' }] }),
    );
    const candidates = path.join(repoRoot, 'server', 'candidates');
    const before = readdirSync(candidates).length;
    const r = spawnSync(process.execPath, [cliFile, '--report', report, '--out-dir', 'server/candidates', '--run'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(r.status).toBe(2);
    expect(readdirSync(candidates).length).toBe(before);
    expect(existsSync(path.join(candidates, 'manifest.json'))).toBe(false);
  });

  it('没有可生成的 finding → exit 1（不假装成功）；--check 自检 exit 0', () => {
    const dir = tmp();
    const report = path.join(dir, 'report.json');
    writeFileSync(report, JSON.stringify({ findings: [{ rule: 'X2L-cross-hotspot', file: 'a.ts', line: 1 }] }));
    const none = spawnSync(process.execPath, [cliFile, '--report', report, '--out-dir', path.join(dir, 'out')], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(none.status).toBe(1);
    const check = spawnSync(process.execPath, [cliFile, '--check'], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(check.status, check.stderr).toBe(0);
    expect(check.stdout).toContain('[OK]');
  });

  it('接线：根 package.json 注册 review:repro', () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.['review:repro']).toContain('scripts/review/repro-test.mjs');
  });
});
