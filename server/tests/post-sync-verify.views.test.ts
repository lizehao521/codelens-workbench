/**
 * post-sync-verify 工作台视图组件判据测试（轮 8 · R8-NEW-5 · 修复·边界）。
 *
 * 旧实现按「出现次数」累加 found：同一视图文件若同时出现在 src/ 与 src/components/，
 * found 会超过 total（7）→ `found === total` 恒 false → 假红「待验证」。
 * 本文件先钉住旧行为（重复文件 → 待验证，红），修后按唯一视图名计数 → 验证通过（绿）；
 * 同时锁负例：缺 1 个视图仍必须「待验证」。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkWorkbench } from '../src/services/post-sync-verify/workbench-verifier.js';
import type { CheckerContext, VerificationRecord } from '../src/services/post-sync-verify/types.js';

const VIEWS = ['Dashboard.tsx', 'Timeline.tsx', 'DuelBoard.tsx', 'ProbePipeline.tsx', 'OpsConsole.tsx', 'DecisionsView.tsx', 'RoundDetail.tsx'];

let sandboxRoot: string;

function ctx(): CheckerContext {
  return { sandboxRoot, signal: new AbortController().signal };
}

function writeRel(rel: string, content = '// view\n'): void {
  const full = path.join(sandboxRoot, rel);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content, 'utf-8');
}

async function viewsRecord(): Promise<VerificationRecord> {
  const records = await checkWorkbench([], ctx());
  const r = records.find((x) => x.编号 === '已完成-工作台-视图');
  expect(r, '未找到 已完成-工作台-视图 记录').toBeDefined();
  return r!;
}

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-views-'));
});

afterEach(() => {
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R8-NEW-5 工作台视图判据按唯一视图名计数', () => {
  it('正例：七个视图齐备于 components/ → 验证通过', async () => {
    for (const v of VIEWS) writeRel(path.join('codelens-evolution-workbench', 'client', 'src', 'components', v));
    expect((await viewsRecord()).结论).toBe('验证通过');
  });

  it('正例（红→绿）：同一视图同时出现在 src/ 与 components/ → 不重复计数，验证通过', async () => {
    for (const v of VIEWS) writeRel(path.join('codelens-evolution-workbench', 'client', 'src', 'components', v));
    // 重复文件（迁移中间态/两处副本）：旧实现 found=8 > total=7 → 假红「待验证」
    writeRel(path.join('codelens-evolution-workbench', 'client', 'src', 'Dashboard.tsx'));
    expect((await viewsRecord()).结论).toBe('验证通过');
  });

  it('负例：缺少 1 个视图 → 待验证 + 备注 6/7', async () => {
    for (const v of VIEWS.slice(0, 6)) writeRel(path.join('codelens-evolution-workbench', 'client', 'src', 'components', v));
    const r = await viewsRecord();
    expect(r.结论).toBe('待验证');
    expect(r.备注).toContain('6/7');
  });
});
