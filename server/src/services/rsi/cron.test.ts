/**
 * 判据 · RSI 调度器 cron 真解析（S2 / 可复算）
 *
 * 缺陷背景：调度器把 cron 表达式只落库、不解析，实际按固定 6 小时间隔跑，
 * 于是「每天 3 点」与「每 6 小时」行为完全一致，配置形同装饰。
 * 本文件用固定天锚点（new Date(y,m,d,h,mi)）钉住跨日/跨月/dom-dow 语义，
 * 避免随机器时区与当前时刻漂移。
 */
import { describe, it, expect } from 'vitest';
import { parseCron, nextCronTime } from './cron.js';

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

  it('dom 与 dow 同时限定时的「或」语义', () => {
    // 每月 15 日 或 周一，9:00
    const s = parseCron('0 9 15 * 1');
    // 2026-01-12 是周一（非 15 日）→ 应命中
    const from = new Date(2026, 0, 12, 9, 0, 0);
    const next = nextCronTime(s, from);
    // 下一个周一是 1-19，但 1-15 更早（15 日命中 dom）
    expect(next.getDate()).toBe(15);
    expect(next.getHours()).toBe(9);
  });
});