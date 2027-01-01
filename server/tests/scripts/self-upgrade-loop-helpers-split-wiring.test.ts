/**
 * R148-T3-C4 characterization：self-upgrade-loop.ts 拆分出 scripts/lib/self-upgrade-loop.helpers.ts。
 * 锁住搬迁后行为等价与接线：路径上下文注入、账本读写/升级集合折叠、围栏参数拼装、围栏输出解析。
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fenceArgs, initLoopHelperPaths, ledger, parseFence, readLedger, run, upgradedSet,
} from '../../scripts/lib/self-upgrade-loop.helpers.js';

let dir = '';
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-c4-'));
  initLoopHelperPaths({ server: process.cwd(), work: path.join(dir, 'work'), ledger: path.join(dir, 'ledger.jsonl') });
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('R148-T3-C4 self-upgrade-loop 辅助函数拆分', () => {
  it('静态接线：主脚本 import helpers、调用 initLoopHelperPaths，原函数体不再留在主文件', () => {
    const mainSrc = readFileSync(path.resolve(process.cwd(), 'scripts/self-upgrade-loop.ts'), 'utf8');
    const helperSrc = readFileSync(path.resolve(process.cwd(), 'scripts/lib/self-upgrade-loop.helpers.ts'), 'utf8');
    expect(mainSrc).toContain("from './lib/self-upgrade-loop.helpers.js'");
    expect(mainSrc).toContain('initLoopHelperPaths({ server: SERVER, work: WORK, ledger: LEDGER });');
    expect(mainSrc).toContain('export { loadPriorDiagnosis }');
    expect(mainSrc).not.toContain('function quoteArg(');
    expect(helperSrc).toContain('function quoteArg(');
    expect(helperSrc).toContain('export function run(');
    expect(helperSrc).toContain('export function fenceArgs(');
    expect(helperSrc).toContain('export function diagnose(');
    expect(helperSrc).toContain('export function ledger(');
    expect(helperSrc).toContain('export function readLedger(');
    expect(helperSrc).toContain('export function upgradedSet(');
  });

  it('fenceArgs：包名/目标/判据/排除项/人工放行逐项拼装', () => {
    const args = fenceArgs(
      {
        id: 'x', allowed: ['a.ts', 'b.ts'], judge: 'j.test.ts', package: 'client',
        excludeJudges: ['old.test.ts'], acceptCurrent: 'confirmed', requireAllTargets: true,
      },
      ['p.test.ts'],
    );
    expect(args).toEqual([
      'scripts/check-self-upgrade.mjs', '--package=client', '--allowed=a.ts,b.ts', '--judge=j.test.ts', '--full',
      '--exclude-judges=old.test.ts,p.test.ts', '--accept-current=confirmed', '--require-all-targets',
    ]);
  });

  it('parseFence：九项布尔按围栏输出原文解析', () => {
    const out = [
      'PASS  类型检查通过（tsc --noEmit）', 'PASS  判据通过：j', 'PASS  全量回归通过', 'PASS  受保护路径零改动',
    ].join('\n');
    expect(parseFence(out)).toEqual({
      reached: true, targetChanged: false, typeOk: true, judgeOk: true, fullOk: true,
      protectedIntact: true, judgeTampered: false, typeRan: true, fullRan: true,
    });
    expect(parseFence('FAIL  判据被改写').judgeTampered).toBe(true);
  });

  it('ledger/readLedger/upgradedSet：写入带 at 时间戳，superseded 作废旧结论', () => {
    ledger({ task: 't1', verdict: 'upgraded' });
    ledger({ task: 't2', verdict: 'verified' });
    expect(readLedger().map((e) => e.task)).toEqual(['t1', 't2']);
    expect(typeof readLedger()[0]?.at).toBe('string');
    expect([...upgradedSet()].sort()).toEqual(['t1', 't2']);
    ledger({ task: 't1', verdict: 'superseded' });
    expect([...upgradedSet()]).toEqual(['t2']);
  });

  it('run：走通子进程并返回 ok/out（默认 cwd 取注入的 server）', () => {
    const r = run('node', ['-e', 'console.log(42)'], 10_000);
    expect(r.ok).toBe(true);
    expect(r.out.trim()).toBe('42');
  });
});
