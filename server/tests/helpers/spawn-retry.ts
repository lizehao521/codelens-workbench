/**
 * 闸/判据子进程的负载态重试封装（R135-C1 · backlog S2）。
 *
 * 背景：`server/tests/scripts/` 下成批判据用 `spawnSync(process.execPath, [闸脚本])` 跑真闸。
 * 全量回归按 12 片 × 3 并发跑时，单次 spawn 被 CPU 饿到超过子进程 timeout，`spawnSync`
 * 返回 `status === null`（信号/超时掐断），断言 `expect(r.status).toBe(2)` 于是得到
 * 「expected null to be 2」——这是**尺子没跑起来（UNEXEC）**，不是判据失败。
 *
 * 本封装只做两件事：
 *   1. 真实退出码（含非 0）一次即回，**绝不重试**——判据语义不放宽；
 *   2. `status === null` 且非「命令起不来」（ENOENT/EACCES/E2BIG 等 spawn 错误）时，
 *      按 2 倍 timeout 重试（默认最多 2 次）；全部被掐断才返回 null，并在 stderr 追加
 *      明确的 `[gate-spawn]` 诊断行，避免再被误读成「闸判了非 0」。
 */
import { spawnSync } from 'node:child_process';

export type GateSpawnOutcome = {
  status: number | null;
  stdout: string;
  stderr: string;
  signal: NodeJS.Signals | null;
  errorCode?: string;
};

export type GateSpawnResult = GateSpawnOutcome & {
  attempts: number;
  /** 每次尝试实际使用的子进程 timeout（ms）；第 i 次为 base × 2^(i-1)。 */
  timeouts: number[];
};

export type GateSpawnOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** 首次尝试的单次子进程 timeout；重试按 2 倍放大。默认 45s。 */
  timeoutMs?: number;
  /** 最多尝试次数（含首次）。默认 2。 */
  attempts?: number;
};

/** spawn 自身失败（命令不存在/无权限/参数过长）不属负载，重试无意义。 */
function isSpawnFailure(outcome: GateSpawnOutcome): boolean {
  return typeof outcome.errorCode === 'string' && outcome.errorCode !== 'ETIMEDOUT';
}

/**
 * 纯重试骨架：便于单测注入假 spawn，不依赖真实进程时序。
 * 仅当结果是 `status === null` 且不是 spawn 失败时重试。
 */
export function runWithNullRetry(
  spawnOnce: (timeoutMs: number) => GateSpawnOutcome,
  opts: { timeoutMs: number; attempts: number },
): GateSpawnResult {
  const attempts = Math.max(1, Math.floor(opts.attempts));
  const timeouts: number[] = [];
  let last: GateSpawnOutcome = { status: null, stdout: '', stderr: '', signal: null };
  for (let i = 0; i < attempts; i += 1) {
    const timeoutMs = opts.timeoutMs * 2 ** i;
    timeouts.push(timeoutMs);
    last = spawnOnce(timeoutMs);
    const retryable = last.status === null && !isSpawnFailure(last);
    if (!retryable) {
      return { ...last, attempts: i + 1, timeouts };
    }
  }
  const detail = `signal=${last.signal ?? 'none'}`;
  const note =
    `[gate-spawn] 子进程连续 ${attempts} 次被信号/超时终止（${detail}；timeouts=${timeouts.join('/')}ms）` +
    '——属 UNEXEC（尺子没跑起来），不是判据失败\n';
  return {
    ...last,
    stderr: last.stderr ? `${last.stderr.replace(/\s*$/, '')}\n${note}` : note,
    attempts,
    timeouts,
  };
}

/** 同步跑一个闸/判据子进程；负载态 `status === null` 时自动放大 timeout 重试。 */
export function spawnGateSync(
  command: string,
  args: string[],
  opts: GateSpawnOptions = {},
): GateSpawnResult {
  const timeoutMs = opts.timeoutMs ?? 45_000;
  const attempts = opts.attempts ?? 2;
  return runWithNullRetry(
    (timeout) => {
      const r = spawnSync(command, args, {
        cwd: opts.cwd,
        env: opts.env,
        encoding: 'utf8',
        timeout,
      });
      return {
        status: r.status,
        stdout: r.stdout ?? '',
        stderr: r.stderr ?? '',
        signal: r.signal ?? null,
        errorCode: (r.error as NodeJS.ErrnoException | undefined)?.code,
      };
    },
    { timeoutMs, attempts },
  );
}
