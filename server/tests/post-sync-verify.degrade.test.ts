/**
 * post-sync-verify 降级路径负例测试（轮 6 · R6-C4 · 空转#4）。
 *
 * 空转#4：旧测试全是「字段非空 + 枚举包含」的形状断言，真命门——结论从
 * 「验证通过」降级为「待验证」的边界——从未被负例锁定。
 * 本文件在**空沙箱**（tmpdir 空目录）下跑三个检查器：
 *   必需项结论必须为「待验证」，任何一条出现「验证通过」即红。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkBaseline } from '../src/services/post-sync-verify/baseline-verifier.js';
import { checkDeliverables } from '../src/services/post-sync-verify/deliverable-checker.js';
import { checkWorkbench } from '../src/services/post-sync-verify/workbench-verifier.js';
import type { CheckerContext, CompletedItem } from '../src/services/post-sync-verify/types.js';

let sandboxRoot: string;

function ctx(): CheckerContext {
  return { sandboxRoot, signal: new AbortController().signal };
}

const FIVE_COMPLETED: CompletedItem[] = [
  { category: '审计闭环', rawText: '审计闭环', sectionRef: '2.1' },
  { category: '落地模块', rawText: '落地模块', sectionRef: '2.2' },
  { category: '验收基线', rawText: '验收基线', sectionRef: '2.3' },
  { category: '推演工作台', rawText: '推演工作台', sectionRef: '2.4' },
  { category: '决策留痕', rawText: '决策留痕', sectionRef: '2.5' },
];

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-degrade-'));
});

afterEach(() => {
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R6-C4 空沙箱降级负例：必需项不得出现「验证通过」', () => {
  it('checkBaseline：空沙箱 6 条基线全部「待验证」', async () => {
    const records = await checkBaseline([], ctx());
    expect(records).toHaveLength(6);
    for (const r of records) {
      expect(r.结论, `${r.编号} 在空沙箱下出现「${r.结论}」`).toBe('待验证');
    }
  });

  it('checkDeliverables：空沙箱 5 类分派全部「待验证」，无「验证通过」', async () => {
    const records = await checkDeliverables(FIVE_COMPLETED, ctx());
    expect(records.length).toBeGreaterThan(0);
    for (const r of records) {
      expect(r.结论, `${r.编号} 在空沙箱下出现「${r.结论}」`).toBe('待验证');
    }
  });

  it('checkWorkbench：空沙箱 5 要素全部「待验证」', async () => {
    const records = await checkWorkbench([FIVE_COMPLETED[3]!], ctx());
    expect(records).toHaveLength(5);
    for (const r of records) {
      expect(r.结论, `${r.编号} 在空沙箱下出现「${r.结论}」`).toBe('待验证');
    }
  });
});
