/**
 * 判据 · 限流窗口语义（R17-C4）。
 *
 * 背景：`rate-limit.ts:1,22` 旧注释写「sliding-window」，实现是**固定窗口** ——
 * `takeSlot` 只在桶不存在/过期时置 `resetAt = now + windowMs`，窗口内后续命中只
 * `count += 1`，**不续期**。本文件把真实语义钉住（`resetAt` 不续期 / 过期归零 /
 * 新窗口重计 / 边界可突发），使注释与实现从此不可能再分叉：谁把实现改成滑动窗口
 * （resetAt 后移）或跨窗累加，这里就会红。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/rate-limit-window.test.ts
 */
import { describe, expect, it } from 'vitest';
import { RateLimiter } from '../src/middlewares/rate-limit.js';

function make(): RateLimiter {
  return new RateLimiter({ windowMs: 1000, startCleanup: false });
}

describe('R17-C4 RateLimiter 固定窗口语义（口径锁）', () => {
  it('窗口内计数累加；resetAt 不随命中续期（固定窗口，不是滑动窗口）', () => {
    const limiter = make();
    limiter.takeSlot('k', 0);
    expect(limiter.currentCount('k', 0)).toBe(1);
    expect(limiter.resetAt('k', 0)).toBe(1000);

    limiter.takeSlot('k', 900);
    expect(limiter.currentCount('k', 900)).toBe(2);
    // 若被改成滑动窗口，resetAt 会变成 1900 —— 这条必须红
    expect(limiter.resetAt('k', 900)).toBe(1000);
  });

  it('过期归零：currentCount 在 resetAt 时刻返回 0', () => {
    const limiter = make();
    limiter.takeSlot('k', 0);
    expect(limiter.currentCount('k', 999)).toBe(1);
    expect(limiter.currentCount('k', 1000)).toBe(0);
  });

  it('新窗口从下一次命中重新起算（不跨窗累加）', () => {
    const limiter = make();
    limiter.takeSlot('k', 0);
    limiter.takeSlot('k', 10);
    expect(limiter.currentCount('k', 1000)).toBe(0);

    limiter.takeSlot('k', 1000);
    expect(limiter.currentCount('k', 1000)).toBe(1);
    expect(limiter.resetAt('k', 1000)).toBe(2000);
  });

  it('窗口边界可突发 2N（固定窗口的如实代价）', () => {
    const limiter = make();
    for (let i = 0; i < 3; i += 1) limiter.takeSlot('k', 0);
    limiter.takeSlot('k', 900);
    expect(limiter.currentCount('k', 999)).toBe(4);
    // 跨过 resetAt=1000 后新窗口重新开始（旧窗口的 4 次不计入新窗）
    limiter.takeSlot('k', 1000);
    expect(limiter.currentCount('k', 1000)).toBe(1);
    expect(limiter.resetAt('k', 1000)).toBe(2000);
  });
});
