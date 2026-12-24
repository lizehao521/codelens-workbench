/**
 * post-sync-verify 检查器异常降级测试（轮 6 · R6-C5 · 空转#6）。
 *
 * 空转#6：结论类型声明四值（验证通过/待验证/追踪中/异常），但「异常」无生产者——
 * 单检查器抛错直接中断整个 verify 流程。
 * R6-C5：单检查器抛错 → 该条产出「异常」结论记录，其余类别照常产出，流程完成。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// 让「验收基线」子检查器抛错（只在本文件生效）
vi.mock('../src/services/post-sync-verify/baseline-verifier.js', () => ({
  checkBaseline: async () => {
    throw new Error('baseline boom');
  },
}));

import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { checkDeliverables } from '../src/services/post-sync-verify/deliverable-checker.js';
import { VerifyService } from '../src/services/post-sync-verify/verify.service.js';
import { VerifyRepository } from '../src/services/post-sync-verify/report.repository.js';
import { loadVerifyConfig } from '../src/services/post-sync-verify/config.js';
import type { CheckerContext, CompletedItem, VerifyExecutionContext } from '../src/services/post-sync-verify/types.js';

const FIVE_COMPLETED: CompletedItem[] = [
  { category: '审计闭环', rawText: '审计闭环', sectionRef: '2.1' },
  { category: '落地模块', rawText: '落地模块', sectionRef: '2.2' },
  { category: '验收基线', rawText: '验收基线', sectionRef: '2.3' },
  { category: '推演工作台', rawText: '推演工作台', sectionRef: '2.4' },
  { category: '决策留痕', rawText: '决策留痕', sectionRef: '2.5' },
];

const REPORT = `# 报告

> 生成时间：2026-11-29 20:32

## 一、同步状态核查

| 核查项 | 结论 |
|---|---|
| 主仓库工作区 ↔ repo-push 镜像 | 逐文件完全一致 |

## 二、已完成清单

### 2.1 审计/对抗闭环 A-1 → A-16
审计闭环内容。

### 2.2 落地到 CI/src 的正式模块
落地模块内容。

### 2.3 验收基线（全部实测）
验收基线内容。

### 2.4 推演工作台（全栈工程）
推演工作台内容。

### 2.5 决策留痕
决策留痕内容。

## 三、未完成 / 待办清单

### 3.1 未 promote 的架构候选
未 promote 候选内容。

### 3.2 降级观察项
降级观察项内容。

### 3.3 环境遗留
环境遗留内容。

### 3.4 派单/模型侧顽疾
派单顽疾内容。

### 3.5 本次合并补齐的缺口
合并缺口内容。
`;

let sandboxRoot: string;
let db: Db;

function checkerCtx(): CheckerContext {
  return { sandboxRoot, signal: new AbortController().signal };
}

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-resilience-'));
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R6-C5 单检查器抛错 → 该条产出「异常」记录且流程完成', () => {
  it('checkDeliverables：验收基线抛错 → 异常记录 + 其他类别照常产出', async () => {
    const records = await checkDeliverables(FIVE_COMPLETED, checkerCtx());
    const abnormal = records.filter((r) => r.结论 === '异常');
    expect(abnormal).toHaveLength(1);
    expect(abnormal[0]!.编号).toBe('已完成-验收基线-异常');
    expect(abnormal[0]!.备注).toContain('baseline boom');
    // 其他类别照常产出
    expect(records.some((r) => r.编号 === '已完成-审计闭环-A-1')).toBe(true);
    expect(records.some((r) => r.编号 === '已完成-决策留痕')).toBe(true);
  });

  it('VerifyService.verify：检查器抛错不中断流程，document 含「异常」结论', async () => {
    writeFileSync(path.join(sandboxRoot, 'codelens-sync-and-status-report.md'), REPORT, 'utf-8');
    const svc = new VerifyService(new VerifyRepository(db), loadVerifyConfig({}));
    const execCtx: VerifyExecutionContext = {
      sandboxRoot, signal: new AbortController().signal, reportProgress: () => {},
    };
    const result = await svc.verify({ reportPath: 'codelens-sync-and-status-report.md', range: '全部' }, execCtx);
    expect(result.completedRecords.some((r) => r.结论 === '异常')).toBe(true);
    expect(result.document).toContain('结论：异常');
    // 流程完成：持久化与文档都在
    expect(result.verifyId).not.toBe('');
    expect(result.trackingRecords.length).toBeGreaterThan(0);
  });
});
