/**
 * post-sync-verify 配置连通性测试（轮 6 · R6-C2）。
 *
 * 空转#2：VerifyConfig.timeoutMs / reportPath 曾被解析、被注入、从不被读。
 * R6-C2 验收判据：
 *   ① config.timeoutMs 参与 deadline 计算（env=1000 → 长流程抛 VERIFY_TIMEOUT；
 *      env=120000 → 不抛）；
 *   ② handler 默认 reportPath 读 config.reportPath（设 env custom.md →
 *      不传参时读 custom.md）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { VerifyService } from '../src/services/post-sync-verify/verify.service.js';
import { VerifyRepository } from '../src/services/post-sync-verify/report.repository.js';
import { loadVerifyConfig, POST_SYNC_VERIFY_SCHEMA } from '../src/services/post-sync-verify/config.js';
import { postSyncVerifyTool, setPostSyncVerifyService } from '../src/tools/builtin/post-sync-verify.tool.js';
import type { VerifyExecutionContext } from '../src/services/post-sync-verify/types.js';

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

let db: Db;
let sandboxRoot: string;
let repo: VerifyRepository;

function ctx(): VerifyExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

/** 用「持久化延迟」模拟长流程；延迟发生在最后一个超时检查点之前。 */
function slowRepo(delayMs: number): VerifyRepository {
  return {
    saveRecord: async (record: Parameters<VerifyRepository['saveRecord']>[0]) => {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return repo.saveRecord(record);
    },
    getRecord: (id: string) => repo.getRecord(id),
  } as unknown as VerifyRepository;
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-cfg-'));
  repo = new VerifyRepository(db);
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R6-C2 ① config.timeoutMs 参与 deadline 计算', () => {
  it('env timeout=1000 的长流程 → 抛 VERIFY_TIMEOUT', async () => {
    writeFileSync(path.join(sandboxRoot, 'codelens-sync-and-status-report.md'), REPORT, 'utf-8');
    const svc = new VerifyService(slowRepo(1100), loadVerifyConfig({ POST_SYNC_VERIFY_TIMEOUT_MS: '1000' }));
    const request = { reportPath: 'codelens-sync-and-status-report.md', range: '全部' as const };
    await expect(svc.verify(request, ctx())).rejects.toThrow('VERIFY_TIMEOUT');
  });

  it('env timeout=120000 的同形态长流程 → 不抛（预算内完成）', async () => {
    writeFileSync(path.join(sandboxRoot, 'codelens-sync-and-status-report.md'), REPORT, 'utf-8');
    const svc = new VerifyService(slowRepo(20), loadVerifyConfig({ POST_SYNC_VERIFY_TIMEOUT_MS: '120000' }));
    const request = { reportPath: 'codelens-sync-and-status-report.md', range: '全部' as const };
    const result = await svc.verify(request, ctx());
    expect(result.verifyId).not.toBe('');
  });
});

describe('R6-C2 ② handler 默认 reportPath 读 config.reportPath', () => {
  it('env 设 custom.md → 不传 reportPath 时读 custom.md', async () => {
    writeFileSync(path.join(sandboxRoot, 'custom.md'), REPORT, 'utf-8');
    const svc = new VerifyService(repo, loadVerifyConfig({ POST_SYNC_VERIFY_REPORT_PATH: 'custom.md' }));
    setPostSyncVerifyService(svc);
    const outcome = await postSyncVerifyTool.handler(
      {},
      {
        sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1,
        sandboxRoot, signal: new AbortController().signal, reportProgress: () => {},
      },
    );
    expect(outcome.ok).toBe(true);
    const data = outcome.data as { range: string; completedCount: number };
    expect(data.range).toBe('全部');
    expect(data.completedCount).toBeGreaterThan(0);
  });
});

describe('R6-C3 死配置 outputDir 已摘除（零消费字段，等价精炼）', () => {
  it('POST_SYNC_VERIFY_SCHEMA 与 VerifyConfig 均不再含 OUTPUT_DIR / outputDir', () => {
    expect('POST_SYNC_VERIFY_OUTPUT_DIR' in POST_SYNC_VERIFY_SCHEMA).toBe(false);
    expect(Object.keys(POST_SYNC_VERIFY_SCHEMA).sort()).toEqual([
      'POST_SYNC_VERIFY_REPORT_PATH',
      'POST_SYNC_VERIFY_TIMEOUT_MS',
    ]);
    expect(Object.keys(loadVerifyConfig({})).sort()).toEqual(['reportPath', 'timeoutMs']);
  });
});
