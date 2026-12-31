/**
 * 判据 · spawn 型闸子进程的负载态重试封装（R135-C1 · backlog S2）。
 *
 * 钉住三条口径：
 *   1. 真实退出码（含非 0）一次即回，**绝不重试**——判据语义不放宽；
 *   2. `status === null`（信号/超时掐断）按 2 倍 timeout 重试，重试成功取真实退出码；
 *   3. 全部被掐断才返回 null，且 stderr 带 `[gate-spawn]` 的 UNEXEC 诊断，不冒充判据红。
 */
import { describe, expect, it } from 'vitest';
import { runWithNullRetry, spawnGateSync, type GateSpawnOutcome } from '../helpers/spawn-retry.js';

const outcome = (patch: Partial<GateSpawnOutcome> = {}): GateSpawnOutcome => ({
  status: null,
  stdout: '',
  stderr: '',
  signal: null,
  ...patch,
});

describe('R135-C1 · spawn 型判据负载态重试（S2）', () => {
  it('真实退出码（含非 0）一次即回，不重试', () => {
    const seen: number[] = [];
    const r = runWithNullRetry(
      (timeout) => {
        seen.push(timeout);
        return outcome({ status: 3, stdout: 'FAIL F4', stderr: 'bad' });
      },
      { timeoutMs: 1000, attempts: 3 },
    );
    expect(r.status).toBe(3);
    expect(r.attempts).toBe(1);
    expect(seen).toEqual([1000]);
    expect(r.timeouts).toEqual([1000]);
    expect(r.stderr).toBe('bad');
  });

  it('status=null 掐断后按 2 倍 timeout 重试，第二次拿到真实退出码', () => {
    const seen: number[] = [];
    const r = runWithNullRetry(
      (timeout) => {
        seen.push(timeout);
        return seen.length === 1
          ? outcome({ status: null, signal: 'SIGTERM' })
          : outcome({ status: 0, stdout: 'PASS' });
      },
      { timeoutMs: 500, attempts: 2 },
    );
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('PASS');
    expect(r.attempts).toBe(2);
    expect(seen).toEqual([500, 1000]);
    expect(r.timeouts).toEqual([500, 1000]);
  });

  it('全部被掐断：返回 null 且 stderr 带 UNEXEC 诊断，不冒充判据红', () => {
    let calls = 0;
    const r = runWithNullRetry(
      () => {
        calls += 1;
        return outcome({ status: null, signal: 'SIGTERM', stderr: '已有诊断' });
      },
      { timeoutMs: 200, attempts: 2 },
    );
    expect(calls).toBe(2);
    expect(r.status).toBeNull();
    expect(r.attempts).toBe(2);
    expect(r.timeouts).toEqual([200, 400]);
    expect(r.stderr).toContain('已有诊断');
    expect(r.stderr).toContain('[gate-spawn]');
    expect(r.stderr).toContain('UNEXEC');
    expect(r.stderr).toContain('timeouts=200/400ms');
  });

  it('spawn 自身失败（ENOENT/EACCES）不重试——那不是负载', () => {
    let calls = 0;
    const r = runWithNullRetry(
      () => {
        calls += 1;
        return outcome({ status: null, errorCode: 'ENOENT' });
      },
      { timeoutMs: 200, attempts: 3 },
    );
    expect(calls).toBe(1);
    expect(r.status).toBeNull();
    expect(r.attempts).toBe(1);
    expect(r.stderr).toBe('');
  });

  it('真进程：非 0 退出码不改写成 null，一次即回', () => {
    const r = spawnGateSync(process.execPath, ['-e', 'process.stdout.write("x");process.exit(3)'], {
      timeoutMs: 15_000,
      attempts: 2,
    });
    expect(r.status).toBe(3);
    expect(r.stdout).toBe('x');
    expect(r.attempts).toBe(1);
  });

  it('真进程：挂起子进程被 timeout 掐断 → null，按 2 倍 timeout 重试后仍如实报 null', () => {
    const r = spawnGateSync(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], {
      timeoutMs: 300,
      attempts: 2,
    });
    expect(r.status).toBeNull();
    expect(r.attempts).toBe(2);
    expect(r.timeouts).toEqual([300, 600]);
    expect(r.stderr).toContain('[gate-spawn]');
  });
});
