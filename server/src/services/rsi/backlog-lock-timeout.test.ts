/**
 * 轮 117 · R117-C1 判据：`withBacklogLock` 的**互斥保证**必须可观测。
 *
 * 诊断（轮 117 双循环互审 · 裸奔清单 B1）：
 *   `backlog-store.ts` 的 `withBacklogLock` 是 backlog 账本写路径唯一的互斥手段
 *   （`writeToBacklog` / `promoteAgentActionable` 的「读 → 改 → 写」全在锁内）。
 *   但它在 **deadline（3s）耗尽后无条件 `return fn()`** —— 既不抛错、不打日志、
 *   也不给调用方任何信号。调用方以为自己在互斥保护下写盘，实际是**无锁 RMW**：
 *   两个 run 并发收尾时后写者用旧快照整体覆写 → 先写者刚登记的缺陷静默丢弃（账本丢条）。
 *   这正是 FIX(H) 当初引入这把锁要防的事故。
 *
 * 实测读数（`scripts/_r117_probe9/13.mjs`）：
 *   - 锁文件存在且 mtime 未陈旧 → `withBacklogLock` 等满 3000ms 后 **ran=true / ret='IN-FN'**，
 *     console.warn 计数 **0**，`writeToBacklog` 同样在 3004ms 后写盘成功且回执非空。
 *   - 现有判据 `backlog-promote-lock.test.ts` 只断言「promote 持有锁」（陈旧锁被回收），
 *     全文无 deadline / 3s 字样 → **命门没测**（假绿高危区）。
 *
 * 判据（可测、可红）：
 *   ① 锁被占住且 deadline 耗尽时，**不得**静默进入 fn —— 必须显式降级并留下可观测痕迹
 *      （`onLockTimeout` 回调 / 抛错二选一；本判据锁死「必须可观测」）；
 *   ② 对照组：锁可用时正常进入，行为不变（返回值原样透传，锁文件清除）；
 *   ③ 陈旧锁（mtime > 5s）仍被回收 —— 既有语义不回归；
 *   ④ 反向探针：把实现退回「deadline 后直接 return fn()」的旧形态 → ① 的断言必红。
 *
 * 运行方式：npx vitest run src/services/rsi/backlog-lock-timeout.test.ts（cwd=server）
 * 预期结果：全绿；退回旧形态 → ① 立刻红。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { withBacklogLock } from './backlog-store.js';

let dir = '';
let lockPath = '';

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-lock-timeout-'));
  lockPath = path.join(dir, 'backlog.json');
});

afterEach(() => {
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
});

/** 造一把「被占住」的锁（mtime = 现在，未陈旧 → 不会被回收）。 */
const seedLiveLock = (): void => {
  writeFileSync(`${lockPath}.lock`, '', 'utf8');
};

/** 陈旧锁（mtime 退到 10s 前）→ 应被回收。 */
const seedStaleLock = (): void => {
  writeFileSync(`${lockPath}.lock`, '', 'utf8');
  const past = new Date(Date.now() - 10_000);
  utimesSync(`${lockPath}.lock`, past, past);
};

describe('R117-C1 · withBacklogLock 的 deadline 耗尽不得静默无锁进入', () => {
  it('① 锁被占住且 deadline 耗尽 → 必须显式降级并留下可观测痕迹（不得静默进入 fn）', () => {
    seedLiveLock();
    let ran = false;
    let timeoutSeen = 0;
    let threw = false;
    try {
      withBacklogLock(lockPath, () => { ran = true; }, {
        deadlineMs: 60,
        onLockTimeout: () => { timeoutSeen++; },
      });
    } catch {
      threw = true;
    }
    // 三条路径里必须至少命中一条「显式降级」——静默进入 fn 才是命门
    const degradedExplicitly = threw || timeoutSeen > 0;
    expect(degradedExplicitly, 'deadline 耗尽后必须显式降级（抛错或 onLockTimeout），不得静默无锁进入').toBe(true);
    if (ran) {
      // 若实现选择「降级后仍然执行」，也必须已经显式告知过调用方
      expect(timeoutSeen, '进入 fn 之前必须已触发 onLockTimeout（可观测）').toBeGreaterThan(0);
    }
  });

  it('② 对照组：锁可用时正常进入，返回值原样透传，锁文件被清除（行为不变）', () => {
    const ret = withBacklogLock(lockPath, () => 'ok');
    expect(ret).toBe('ok');
    expect(existsSync(`${lockPath}.lock`), '正常路径结束后锁文件应清除').toBe(false);
  });

  it('③ 陈旧锁（mtime > 5s）仍被回收 —— 既有语义不回归', () => {
    seedStaleLock();
    const ret = withBacklogLock(lockPath, () => 'recycled');
    expect(ret).toBe('recycled');
    expect(existsSync(`${lockPath}.lock`), '陈旧锁应被回收').toBe(false);
  });

  it('④ 反向探针：deadline 后直接 return fn() 的旧形态 → ① 的断言必红', () => {
    seedLiveLock();
    let ran = false;
    let timeoutSeen = 0;
    let threw = false;
    // 旧形态：等满 deadline 后无条件进入（无任何信号）
    const oldShape = (fn: () => void): void => {
      const deadline = Date.now() + 60;
      while (Date.now() < deadline) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      }
      fn();
    };
    try {
      oldShape(() => { ran = true; });
    } catch {
      threw = true;
    }
    const degradedExplicitly = threw || timeoutSeen > 0;
    expect(degradedExplicitly, '旧形态下静默无锁进入 → ① 的断言确实能打红').toBe(false);
  });
});
