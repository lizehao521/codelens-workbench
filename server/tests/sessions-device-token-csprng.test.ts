/**
 * 判据 · 设备令牌随机源（R29-C4 · P-11 备注补闸）。
 *
 * 背景：`sessions.controller.ts` 文件尾的「测试运行备注（P-11）」写明：
 *   把随机源改回 `sha256Hex(`${Date.now()}:${Math.random()}`).slice(0, 24)`，
 *   现有断言仍会全绿 —— 「随机源强度」这条当前没有用例能杀；最小用例是
 *   「stub `Math.random` 为常量后连续创建两次，令牌仍必须不同」。
 * 本文件就是这条判据：设备令牌是可转让凭证，必须来自 CSPRNG（randomBytes）。
 *
 * 反证（旧实现会红）：旧代码 `dt_${sha256Hex(`${Date.now()}:${Math.random()}`).slice(0,24)}`
 * 在 Math.random 恒定 + Date.now 冻结时，两次 create 产出同一令牌 → 断言失败。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/sessions-device-token-csprng.test.ts
 */
import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { SessionsController } from '../src/controllers/sessions.controller.js';

function makeRow(id: string): never {
  return {
    id,
    title: null,
    provider: 'p',
    model: 'm',
    channel_mode: 'react',
    degraded: 0,
    message_count: 0,
    total_tokens: 0,
    thinking_level: 0,
    project: 'default',
    summary: null,
    created_at: 1,
    updated_at: 1,
  } as never;
}

function makeController(): SessionsController {
  let n = 0;
  // 只提供 createWithRecoveryCode：控制器若退回两步写（create + setRecoveryCode）会立刻抛错变红。
  const sessions = {
    createWithRecoveryCode: (_input: unknown, hashForId: (id: string) => string) => {
      n += 1;
      const id = `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
      const row = makeRow(id) as unknown as { id: string; recovery_code_hash?: string };
      row.recovery_code_hash = hashForId(row.id);
      return row;
    },
  } as never;
  return new SessionsController(sessions, {} as never, {} as never, {} as never, {} as never);
}

function createOnce(controller: SessionsController): { deviceToken: string; recoveryCode: string } {
  let payload: unknown;
  const res = {
    status: () => res,
    json: (b: unknown) => {
      payload = b;
      return res;
    },
  } as unknown as Response;
  const req = {
    body: { provider: 'p', model: 'm' },
    header: () => undefined,
  } as unknown as Request;
  controller.create(req, res);
  return payload as { deviceToken: string; recoveryCode: string };
}

describe('R29-C4 · 设备令牌必须是 CSPRNG（P-11 备注补闸）', () => {
  it('Math.random 恒定 + Date.now 冻结：连续两次 create 的 deviceToken 仍必须不同', () => {
    const spyRandom = vi.spyOn(Math, 'random').mockReturnValue(0.123456789);
    const spyNow = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    try {
      const controller = makeController();
      const a = createOnce(controller);
      const b = createOnce(controller);
      expect(a.deviceToken).toMatch(/^dt_[0-9a-f]{24}$/);
      expect(b.deviceToken).toMatch(/^dt_[0-9a-f]{24}$/);
      expect(a.deviceToken).not.toBe(b.deviceToken);
    } finally {
      spyRandom.mockRestore();
      spyNow.mockRestore();
    }
  });
});
