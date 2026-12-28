/**
 * 轮 101 · R101-C1 判据：`L2Q-empty-catch` 规则「有据静默」放行口径。
 *
 * 缺口（R101-G1 · 本轮诊断）：CI static job 的阻断步骤 `cross-review --gate` 报
 * **4 项 P1 回归**（新增违规 80 项，其中 P1 4 项），而基线 JSON 已入库、4 项命中
 * 全在已入库文件 → 不是本地脏文件造成的假红。根因之一是 `L2Q-empty-catch` 把
 * **已写明忽略理由**的空 catch 也判 P1（规则自己写的 fix 就是「或写明为何可忽略」）。
 *
 * 本轮钉死（三条）：
 *   1) 口径纯函数 `hasSilenceJustification(blockText)`：非空注释 → 有据；空白 / 只有
 *      分隔符 → 无据（无据者仍判 P1，不许静默洗绿）。
 *   2) 接线：`L2Q-empty-catch` 真的调它，且 findings 带 `silenced` 证据字段。
 *   3) e2e：本仓真跑一次 cross-review —— 有据空 catch 不再出现在 `--gate` 的
 *      **阻断项**里；无据空 catch 仍被扫出来（判别力，防规则被整体关掉）。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const ruleLib = path.join(repoRoot, 'scripts', 'review', 'rules', 'logic-to-quality.mjs');
const crossReview = path.join(repoRoot, 'scripts', 'review', 'cross-review.mjs');

type Hit = { line: number; column: number; symbol: string; evidence: string; silenced?: boolean };
type Rule = { id: string; severity: string; check: (ctx: unknown) => Hit[] };

const loadRules = async (): Promise<Rule[]> =>
  (await import(pathToFileURL(ruleLib).href) as { RULES: Rule[] }).RULES;

/** 用真 AST 造一个 ctx（与 cross-review.mjs 同一条路径，不 mock 解析器）。 */
const loadCtxBuilder = async (): Promise<
  (file: string, relPath: string, code: string, ts: unknown) => Record<string, unknown>
> => {
  const ast = (await import(pathToFileURL(path.join(repoRoot, 'scripts', 'review', 'lib', 'ast.mjs')).href)) as {
    buildFileContext: (file: string, relPath: string, code: string, ts: unknown) => Record<string, unknown>;
    loadTypeScript: (root: string) => unknown;
  };
  const ts = ast.loadTypeScript(repoRoot);
  return (file, relPath, code, t) => ast.buildFileContext(file, relPath, code, t ?? ts);
};

describe('R101-C1 · 有据静默口径（纯函数）', () => {
  it('hasSilenceJustification：注释 → true；空白 / 纯分隔符 → false', async () => {
    const { hasSilenceJustification } = (await import(pathToFileURL(ruleLib).href)) as {
      hasSilenceJustification?: (text: string) => boolean;
    };
    expect(typeof hasSilenceJustification, '规则库必须导出 hasSilenceJustification').toBe('function');
    if (!hasSilenceJustification) return;
    // 有据
    expect(hasSilenceJustification('/* 记账失败不得影响主流程 */')).toBe(true);
    expect(hasSilenceJustification('// 忽略：此处抛错不得吞掉结算')).toBe(true);
    expect(hasSilenceJustification('  // ok  ')).toBe(true);
    // 无据（仍须判 P1）
    expect(hasSilenceJustification('')).toBe(false);
    expect(hasSilenceJustification('   ')).toBe(false);
    expect(hasSilenceJustification('/* */')).toBe(false);
    expect(hasSilenceJustification('//')).toBe(false);
  });
});

describe('R101-C1 · 规则接线（L2Q-empty-catch 调口径 + 带证据）', () => {
  it('空 catch 有注释 → 放行；无注释 → 仍判 P1（判别力自证）', async () => {
    const RULES = await loadRules();
    const rule = RULES.find((r) => r.id === 'L2Q-empty-catch');
    expect(rule, 'L2Q-empty-catch 规则必须存在').toBeTruthy();
    if (!rule) return;
    const build = await loadCtxBuilder();

    // 有据：仍产出条目（留痕），但 silenced=true（下游不进 gate 复算）
    const justified = build('t.ts', 't.ts', 'export function f(){ try { g(); } catch { /* 记账失败不阻断 */ } }\n', null);
    const jHits = rule.check(justified);
    expect(jHits).toHaveLength(1);
    expect(jHits[0]!.silenced).toBe(true);

    // 无据：照判 P1（silenced=false）
    const bare = build('t.ts', 't.ts', 'export function f(){ try { g(); } catch {} }\n', null);
    const hits = rule.check(bare);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.line).toBe(1);
    expect(hits[0]!.silenced).toBe(false);

    // 规则仍叫 empty-catch、仍是 P1 —— 不许把严重级降档洗绿
    expect(rule.severity).toBe('P1');
  });
});

describe('R101-C1 · e2e（本仓真跑：有据空 catch 不再是阻断项）', () => {
  it('--gate 的阻断项里不再有 3 条 L2Q-empty-catch；规则本身仍活着', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cl-r101-'));
    const out = path.join(dir, 'cross.json');
    try {
      const r = spawnSync(process.execPath, [crossReview, '--quiet', '--gate', '--json', out], {
        cwd: repoRoot,
        encoding: 'utf8',
        timeout: 300_000,
      });
      const report = JSON.parse(readFileSync(out, 'utf8')) as {
        findings: { rule: string; severity: string; file: string; silenced?: boolean }[];
        silencedFindings: { rule: string; file: string; silenced: boolean }[];
        gate?: { regressions: { rule: string; severity: string; file: string }[] };
      };
      const blocking = (report.gate?.regressions ?? []).filter((x) => x.severity === 'P0' || x.severity === 'P1');
      const emptyCatchBlocking = blocking.filter((x) => x.rule === 'L2Q-empty-catch');
      expect(emptyCatchBlocking, '3 条有据空 catch 不得再阻断').toEqual([]);

      // 放行必须有痕：3 条有据静默进 silencedFindings（不是静默丢弃）
      const silenced = report.silencedFindings.filter((f) => f.rule === 'L2Q-empty-catch');
      expect(silenced.length, '3 条有据空 catch 必须留痕').toBeGreaterThanOrEqual(3);

      // 判别力：规则没有整体关掉 —— 仓里「无据」空 catch 仍须被判 P1
      const bareFindings = report.findings.filter((f) => f.rule === 'L2Q-empty-catch' && f.silenced === false);
      for (const b of bareFindings) {
        expect(blocking.some((x) => x.file === b.file && x.rule === 'L2Q-empty-catch')).toBe(true);
      }
      expect(typeof r.status).toBe('number');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 300_000);
});
