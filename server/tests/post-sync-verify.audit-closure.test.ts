/**
 * post-sync-verify 审计闭环内容判据测试（轮 6 · R6-C11 · 裸奔#4）。
 *
 * 旧实现只做文件名前缀匹配，空文件也能拿「验证通过」——名实不符。
 * R6-C11：A-1→A-16 每项 = 文件存在 + 非空 + 含裁决关键词（「裁决」/「结论」）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkDeliverables } from '../src/services/post-sync-verify/deliverable-checker.js';
import type { CheckerContext, CompletedItem, VerificationRecord } from '../src/services/post-sync-verify/types.js';

let sandboxRoot: string;
let auditDir: string;

const AUDIT_ITEMS: CompletedItem[] = [
  { category: '审计闭环', rawText: '审计闭环', sectionRef: '2.1' },
];

function ctx(): CheckerContext {
  return { sandboxRoot, signal: new AbortController().signal };
}

async function recordOf(id: string): Promise<VerificationRecord> {
  const records = await checkDeliverables(AUDIT_ITEMS, ctx());
  const r = records.find((x) => x.编号 === id);
  expect(r, `未找到记录 ${id}`).toBeDefined();
  return r!;
}

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-audit-'));
  auditDir = path.join(sandboxRoot, 'docs', 'audit', 'codelens-rsi-loop');
  mkdirSync(auditDir, { recursive: true });
});

afterEach(() => {
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R6-C11 审计闭环：存在性 + 非空 + 裁决关键词', () => {
  it('空文件 codelens-a1.md → 待验证，备注说明为空', async () => {
    writeFileSync(path.join(auditDir, 'codelens-a1.md'), '', 'utf-8');
    const r = await recordOf('已完成-审计闭环-A-1');
    expect(r.结论).toBe('待验证');
    expect(r.备注).toContain('为空');
  });

  it('有内容但无裁决关键词 → 待验证，备注说明缺少关键词', async () => {
    writeFileSync(path.join(auditDir, 'codelens-a2.md'), '随便写点东西没有关键词', 'utf-8');
    const r = await recordOf('已完成-审计闭环-A-2');
    expect(r.结论).toBe('待验证');
    expect(r.备注).toContain('关键词');
  });

  it('非空且含裁决关键词 → 验证通过', async () => {
    writeFileSync(path.join(auditDir, 'codelens-a3-verdict.md'), '# A-3\n裁决：通过\n结论：无红线\n', 'utf-8');
    const r = await recordOf('已完成-审计闭环-A-3');
    expect(r.结论).toBe('验证通过');
    expect(r.备注).toBe('无');
  });

  it('缺失文件仍为 待验证（原口径不回退）', async () => {
    const r = await recordOf('已完成-审计闭环-A-16');
    expect(r.结论).toBe('待验证');
    expect(r.备注).toBe('A-16 交付物文件未找到');
  });
});
