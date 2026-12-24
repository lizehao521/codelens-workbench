/**
 * post-sync-verify 结论取值契约测试（轮 7 · R6-NEW-3 · 收窄类型）。
 *
 * 旧状：VerificationConclusion 声明四值（验证通过/待验证/追踪中/异常），但 '追踪中'
 * 无任何生产者（C5 只落了 '异常' 生产者）——「测了个不存在的契约」。
 * R7 选型（按 C5 备选口径收窄）：去掉无生产者的 '追踪中'，结论域 =
 * 验证通过/待验证/异常，并以运行时白名单 VERIFICATION_CONCLUSIONS 锁死；
 * 全部检查器产出必须落在域内（含异常生产路径）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// 让「验收基线」子检查器抛错 → 触发唯一非二值结论 '异常'（只在本文件生效）
vi.mock('../src/services/post-sync-verify/baseline-verifier.js', () => ({
  checkBaseline: async () => {
    throw new Error('r7 conclusion boom');
  },
}));

import { VERIFICATION_CONCLUSIONS } from '../src/services/post-sync-verify/types.js';
import { checkDeliverables } from '../src/services/post-sync-verify/deliverable-checker.js';
import { renderDocument } from '../src/services/post-sync-verify/document-renderer.js';
import type { CheckerContext, CompletedItem, VerificationRecord } from '../src/services/post-sync-verify/types.js';

const FIVE_COMPLETED: CompletedItem[] = [
  { category: '审计闭环', rawText: '审计闭环', sectionRef: '2.1' },
  { category: '落地模块', rawText: '落地模块', sectionRef: '2.2' },
  { category: '验收基线', rawText: '验收基线', sectionRef: '2.3' },
  { category: '推演工作台', rawText: '推演工作台', sectionRef: '2.4' },
  { category: '决策留痕', rawText: '决策留痕', sectionRef: '2.5' },
];

let sandboxRoot: string;

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-concl-'));
});

afterEach(() => {
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R6-NEW-3 结论域收窄为三值（验证通过/待验证/异常）', () => {
  it('白名单恰为三值，且不含无生产者的「追踪中」', () => {
    expect(VERIFICATION_CONCLUSIONS).toEqual(['验证通过', '待验证', '异常']);
    expect(VERIFICATION_CONCLUSIONS).not.toContain('追踪中');
  });

  it('检查器全部产出落在结论域内（含异常生产路径）', async () => {
    const ctx: CheckerContext = { sandboxRoot, signal: new AbortController().signal };
    const records = await checkDeliverables(FIVE_COMPLETED, ctx);
    expect(records.some((r) => r.结论 === '异常')).toBe(true);
    for (const r of records) {
      expect(VERIFICATION_CONCLUSIONS as readonly string[]).toContain(r.结论);
    }
  });

  it('renderDocument 渲染三值结论（不再依赖四值声明）', () => {
    const records: VerificationRecord[] = [
      { 编号: 'c1', 结论: '验证通过', 时间戳: 't', 范围: '全部', 备注: '无', 实证路径: 'p' },
      { 编号: 'c2', 结论: '待验证', 时间戳: 't', 范围: '全部', 备注: '无', 实证路径: 'p' },
      { 编号: 'c3', 结论: '异常', 时间戳: 't', 范围: '全部', 备注: '无', 实证路径: 'p' },
    ];
    const doc = renderDocument('t', '全部', records, []);
    for (const c of VERIFICATION_CONCLUSIONS) expect(doc).toContain(`结论：${c}`);
    expect(doc).not.toContain('追踪中');
  });
});
