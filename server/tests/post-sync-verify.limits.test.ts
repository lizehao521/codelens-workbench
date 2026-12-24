/**
 * post-sync-verify maxResultChars 上限断言（轮 6 · R6-C6 · 空转#7）。
 *
 * 空转#7：data.document 是全量 records + tracking 拼接，估算易破 maxResultChars=12000，
 * 而没有任何测试断言「全量 38+ 条时 outcome.data 的 JSON 长度 ≤ 12000」。
 * A3：执行前先实测——若未破限，本单降级为「补断言防回归」。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { VerifyService } from '../src/services/post-sync-verify/verify.service.js';
import { VerifyRepository } from '../src/services/post-sync-verify/report.repository.js';
import { loadVerifyConfig } from '../src/services/post-sync-verify/config.js';
import { postSyncVerifyTool, setPostSyncVerifyService } from '../src/tools/builtin/post-sync-verify.tool.js';

const FULL_REPORT = `# CodeLens 仓库同步与进展总报告

> 生成时间：2026-11-29 20:32 (GMT+8)

## 一、同步状态核查（核心结论）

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

let db: Db;
let sandboxRoot: string;
let repo: VerifyRepository;

function ctx() {
  return {
    sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1,
    sandboxRoot, signal: new AbortController().signal, reportProgress: () => {},
  };
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-limits-'));
  repo = new VerifyRepository(db);
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R6-C6 maxResultChars 上限断言', () => {
  it('全量 range=全部（38+ 条 records）：JSON.stringify(outcome.data).length ≤ 12000', async () => {
    writeFileSync(path.join(sandboxRoot, 'codelens-sync-and-status-report.md'), FULL_REPORT, 'utf-8');
    setPostSyncVerifyService(new VerifyService(repo, loadVerifyConfig({})));
    const outcome = await postSyncVerifyTool.handler(
      { reportPath: 'codelens-sync-and-status-report.md', range: '全部' },
      ctx(),
    );
    expect(outcome.ok).toBe(true);
    const data = outcome.data as { completedCount: number; trackingCount: number; document: string };
    const serialized = JSON.stringify(outcome.data);
    console.log(
      `[R6-C6] data JSON length=${serialized.length}; document.length=${data.document.length}; ` +
      `completed=${data.completedCount}; tracking=${data.trackingCount}`,
    );
    expect(data.completedCount).toBeGreaterThanOrEqual(38);
    expect(serialized.length).toBeLessThanOrEqual(12000);
  });
});
