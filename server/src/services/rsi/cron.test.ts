/**
 * 判据 · RSI 调度器 cron 真解析（S2 / 可复算）
 *
 * 缺陷背景：调度器把 cron 表达式只落库、不解析，实际按固定 6 小时间隔跑，
 * 于是「每天 3 点」与「每 6 小时」行为完全一致，配置形同装饰。
 * 本文件用固定天锚点（new Date(y,m,d,h,mi)）钉住跨日/跨月/dom-dow 语义，
 * 避免随机器时区与当前时刻漂移。
 */
import { describe, it, expect } from 'vitest';
import { parseCron, nextCronTime, nextCronTimeFromExpr } from './cron.js';

describe('parseCron + nextCronTime', () => {
  it('*/5 * * * * 从 10:00 算出 10:05', () => {
    const s = parseCron('*/5 * * * *');
    const from = new Date(2026, 0, 1, 10, 0, 0);
    const next = nextCronTime(s, from);
    expect(next.getHours()).toBe(10);
    expect(next.getMinutes()).toBe(5);
  });

  it('0 3 * * * 从 10:00 算出次日 03:00', () => {
    const s = parseCron('0 3 * * *');
    const from = new Date(2026, 0, 1, 10, 0, 0);
    const next = nextCronTime(s, from);
    expect(next.getDate()).toBe(2);
    expect(next.getHours()).toBe(3);
    expect(next.getMinutes()).toBe(0);
  });

  it('0 0 1 * * 算出下月 1 日 00:00', () => {
    const s = parseCron('0 0 1 * *');
    const from = new Date(2026, 0, 15, 12, 0, 0);
    const next = nextCronTime(s, from);
    expect(next.getMonth()).toBe(1); // 2 月
    expect(next.getDate()).toBe(1);
    expect(next.getHours()).toBe(0);
    expect(next.getMinutes()).toBe(0);
  });

  it('30 9 * * 1-5 命中工作日', () => {
    const s = parseCron('30 9 * * 1-5');
    // 2026-01-05 是周一
    const from = new Date(2026, 0, 5, 9, 0, 0);
    const next = nextCronTime(s, from);
    expect(next.getDay()).toBeGreaterThanOrEqual(1);
    expect(next.getDay()).toBeLessThanOrEqual(5);
    expect(next.getHours()).toBe(9);
    expect(next.getMinutes()).toBe(30);
  });

  it('非法表达式抛错', () => {
    expect(() => parseCron('61 * * * *')).toThrow(/invalid cron/);
    expect(() => parseCron('a b c d e')).toThrow(/invalid cron/);
  });

  it('显式声明的不支持扩展（L/W/#/秒段）一律抛 invalid cron；受支持写法仍可解析（R20-C6）', () => {
    for (const expr of ['0 0 L * *', '0 0 * * 1L', '0 0 15W * *', '0 0 * * 1#2', '0 0 0 * * *']) {
      expect(() => parseCron(expr)).toThrow(/invalid cron/);
    }
    // 对照：同位置的普通值仍解析成功（不是把整个字段都拒了）
    expect(parseCron('0 0 15 * *').daysOfMonth).toEqual([15]);
  });

  it('dom 与 dow 同时限定时的「或」语义（整时刻断言，防 AND 假绿）', () => {
    // 每月 15 日 或 周一，9:00
    const s = parseCron('0 9 15 * 1');
    // 2026-01-12 是周一（非 15 日）→ 应命中；下一个周一是 1-19，但 1-15 更早（15 日命中 dom）
    const from = new Date(2026, 0, 12, 9, 0, 0);
    const next = nextCronTime(s, from);
    expect(next.getTime()).toBe(new Date(2026, 0, 15, 9, 0, 0).getTime());
    // 反例：误走 AND 语义时下一命中是 2026-06-15（周一且 15 日，date 也是 15）——必须不是它
    expect(next.getTime()).not.toBe(new Date(2026, 5, 15, 9, 0, 0).getTime());
  });

  it('nextCronTimeFromExpr 与 parseCron+nextCronTime 同口径（双限定不漏「或」）', () => {
    const from = new Date(2026, 0, 12, 9, 0, 0);
    const viaExpr = nextCronTimeFromExpr('0 9 15 * 1', from).getTime();
    const viaSchedule = nextCronTime(parseCron('0 9 15 * 1'), from).getTime();
    expect(viaExpr).toBe(viaSchedule);
    expect(viaExpr).toBe(new Date(2026, 0, 15, 9, 0, 0).getTime());
  });
});