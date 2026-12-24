/**
 * post-sync-verify 超时检查点 characterization 测试（轮 6 · R6-C13 · 裸奔#6）。
 *
 * 目的：锁住 verify() 四个超时检查点的**错误码与 message 文案逐字不变**。
 * R6-C13 把这 4 处复制粘贴的 signal.aborted 检查收敛为单一 assertNotAborted 出口，
 * 本文件在重构前先跑绿（基线），重构后再跑绿（等价证据）。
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

function makeCtx(signal: AbortSignal, onProgress?: (stage: string, message?: string) => void): VerifyExecutionContext {
  return { sandboxRoot, signal, reportProgress: onProgress ?? (() => {}) };
}

/** 取 rejected 的 message 原文（逐字比对，不用子串匹配）。 */
async function rejectedMessage(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return '(resolved)';
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-timeout-'));
  repo = new VerifyRepository(db);
  writeFileSync(path.join(sandboxRoot, 'r.md'), REPORT, 'utf-8');
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R6-C13 超时检查点文案逐字保持（characterization）', () => {
  it('检查点 1：入参校验后 signal 已中止', async () => {
    const ac = new AbortController();
    ac.abort();
    const svc = new VerifyService(repo, loadVerifyConfig({}));
    const msg = await rejectedMessage(svc.verify({ reportPath: 'r.md', range: '全部' }, makeCtx(ac.signal)));
    expect(msg).toBe('VERIFY_TIMEOUT: 验证超时（信号已中止）');
  });

  it('检查点 2：解析后 signal 已中止', async () => {
    const ac = new AbortController();
    const svc = new VerifyService(repo, loadVerifyConfig({}));
    const ctx = makeCtx(ac.signal, (_stage, message) => {
      if (message === '解析报告') ac.abort();
    });
    const msg = await rejectedMessage(svc.verify({ reportPath: 'r.md', range: '全部' }, ctx));
    expect(msg).toBe('VERIFY_TIMEOUT: 验证超时（解析后信号已中止）');
  });

  it('检查点 3：核查后 signal 已中止', async () => {
    const ac = new AbortController();
    const svc = new VerifyService(repo, loadVerifyConfig({}));
    const ctx = makeCtx(ac.signal, (_stage, message) => {
      if (message === '核查已完成项') ac.abort();
    });
    const msg = await rejectedMessage(svc.verify({ reportPath: 'r.md', range: '全部' }, ctx));
    expect(msg).toBe('VERIFY_TIMEOUT: 验证超时（核查后信号已中止）');
  });

  it('检查点 4：持久化后 signal 已中止', async () => {
    const ac = new AbortController();
    const abortingRepo = {
      saveRecord: async (record: Parameters<VerifyRepository['saveRecord']>[0]) => {
        const id = await repo.saveRecord(record);
        ac.abort();
        return id;
      },
      getRecord: (id: string) => repo.getRecord(id),
    } as unknown as VerifyRepository;
    const svc = new VerifyService(abortingRepo, loadVerifyConfig({}));
    const msg = await rejectedMessage(svc.verify({ reportPath: 'r.md', range: '全部' }, makeCtx(ac.signal)));
    expect(msg).toBe('VERIFY_TIMEOUT: 验证超时（持久化后信号已中止）');
  });
});
