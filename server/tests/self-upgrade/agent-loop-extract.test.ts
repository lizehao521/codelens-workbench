/**
 * agent-loop-extract —— 三块外提的行为与结构判据（NEW39，attribution=human）。
 *
 * 行为：handleTurnCatch 的异常三分类（超时 / 普通错误 / 非 Error 输入）可独立验证。
 * 结构：runTurn 必须真实调用 handleTurnCatch、不再内联超时正则；三个新单元被真实
 * 引用；类内保留同名薄壳——防止「建了模块没人用」。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { handleTurnCatch } from '../../src/services/agent/agent-turn-catch.js';

const loopSrc = readFileSync(
  path.resolve(process.cwd(), 'src/services/agent/agent-loop.service.ts'),
  'utf8',
);

/** 取出某个 private 方法的物理行体（与既有 split 判据同口径）。 */
function methodBody(name: string): string {
  const lines = loopSrc.split(/\r?\n/);
  const start = lines.findIndex((l) => l.includes(`private ${name}(`) || l.includes(`private async ${name}(`));
  if (start < 0) throw new Error(`未找到方法 ${name}`);
  const end = lines.findIndex((l, i) => i > start && /^ {2}private /.test(l));
  return lines.slice(start, end < 0 ? undefined : end).join('\n');
}

describe('handleTurnCatch · 异常分类', () => {
  it('超时类错误 ⇒ UPSTREAM_TIMEOUT 且 retryable', () => {
    const c = handleTurnCatch({ err: new Error('connect ETIMEDOUT 10.1.1.1:443') });
    expect(c.code).toBe('UPSTREAM_TIMEOUT');
    expect(c.stage).toBe('upstream_timeout');
    expect(c.retryable).toBe(true);
  });

  it('普通错误 ⇒ UPSTREAM_ERROR 且不可重试', () => {
    const c = handleTurnCatch({ err: new Error('400 invalid request') });
    expect(c.code).toBe('UPSTREAM_ERROR');
    expect(c.stage).toBe('upstream_error');
    expect(c.retryable).toBe(false);
  });

  it('非 Error 输入 ⇒ 用 String 归一，不抛', () => {
    const c = handleTurnCatch({ err: 'socket timeout' });
    expect(c.message).toBe('socket timeout');
    expect(c.code).toBe('UPSTREAM_TIMEOUT');
  });
});

describe('三块外提 · 结构落地', () => {
  it('runTurn 真实调用 handleTurnCatch，且不再内联超时正则', () => {
    const body = methodBody('runTurn');
    expect(body).toContain('handleTurnCatch(');
    expect(body).not.toContain('ETIMEDOUT');
    expect(body).not.toContain('UND_ERR_');
  });

  it('runTurn 仍保留六个结构字面量（方案 A：判据零改动）', () => {
    const body = methodBody('runTurn');
    expect(body).toContain('runNativeTurn({');
    expect(body).toContain('runReactTurn({');
    expect(body).toContain('ChannelRouter.shouldDegrade(err)');
    expect(body).toContain('adaptOutputBudget(maxTokens)');
    expect(body).toContain("kind: 'degraded'");
    expect(body).toContain("kind: 'retry'");
  });

  it('maybeDepositLesson / finish 保留同名薄壳并委托到新单元', () => {
    expect(methodBody('maybeDepositLesson')).toContain('maybeDepositLesson({');
    expect(methodBody('finish')).toContain('finishRun(');
    expect(loopSrc).toContain("from './agent-lesson-deposit.js'");
    expect(loopSrc).toContain("from './agent-turn-catch.js'");
    expect(loopSrc).toContain("from './agent-finish.js'");
  });

  it('三个新单元均受棘轮约束（≤300 行）', () => {
    for (const rel of [
      'src/services/agent/agent-lesson-deposit.ts',
      'src/services/agent/agent-turn-catch.ts',
      'src/services/agent/agent-finish.ts',
    ]) {
      const n = readFileSync(path.resolve(process.cwd(), rel), 'utf8').split('\n').length;
      expect(n).toBeLessThanOrEqual(300);
    }
  });
});