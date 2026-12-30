/**
 * 进程内 HTTP 指标（可观测性 · 请求侧）。
 *
 * - 计数：total / errors5xx / errors4xx / maxDurationMs / rate5xx（原始浮点，不四舍五入）；
 * - 事件循环延迟：node:perf_hooks 的 monitorEventLoopDelay({ resolution: 20 })，
 *   模块级懒启用一次（enable() 不阻止进程退出）；读数 ns→ms 保留两位小数，
 *   NaN/负值/非有限一律归 0；
 * - getHttpMetrics() 任何情况下不抛，所有读数有限且非负；
 * - resetHttpMetrics() 供测试复位（计数清零 + 直方图 reset）。
 */

import { monitorEventLoopDelay } from 'node:perf_hooks';

export interface EventLoopDelaySummary {
  meanMs: number;
  p99Ms: number;
  maxMs: number;
}

export interface HttpMetrics {
  total: number;
  errors5xx: number;
  errors4xx: number;
  /** errors5xx / total；total=0 时为 0（原始浮点，不四舍五入）。 */
  rate5xx: number;
  maxDurationMs: number;
  eventLoopDelayMs: EventLoopDelaySummary;
}

const counts = { total: 0, errors5xx: 0, errors4xx: 0, maxDurationMs: 0 };

type EventLoopHistogram = ReturnType<typeof monitorEventLoopDelay>;

let histogram: EventLoopHistogram | undefined;
let histogramStarted = false;

/** 懒启用一次事件循环延迟直方图；失败降级为无直方图（读数归零）。 */
function ensureHistogram(): EventLoopHistogram | undefined {
  if (histogramStarted) return histogram;
  histogramStarted = true;
  try {
    const h = monitorEventLoopDelay({ resolution: 20 });
    h.enable();
    histogram = h;
  } catch {
    histogram = undefined;
  }
  return histogram;
}

function nsToMs(ns: number): number {
  if (typeof ns !== 'number' || !Number.isFinite(ns) || ns <= 0) return 0;
  const ms = ns / 1e6;
  if (!Number.isFinite(ms)) return 0;
  return Math.round(ms * 100) / 100;
}

function zeroDelay(): EventLoopDelaySummary {
  return { meanMs: 0, p99Ms: 0, maxMs: 0 };
}

function readEventLoopDelay(): EventLoopDelaySummary {
  try {
    const h = ensureHistogram();
    if (!h) return zeroDelay();
    return {
      meanMs: nsToMs(h.mean),
      p99Ms: nsToMs(h.percentile(99)),
      maxMs: nsToMs(h.max),
    };
  } catch {
    return zeroDelay();
  }
}

/** 记录一次已完成的 HTTP 请求；对非有限 status/duration 容错（不产生 NaN，负 duration 按 0）。 */
export function recordHttpRequest(statusCode: number, durationMs: number): void {
  try {
    ensureHistogram();
    const status = Number.isFinite(statusCode) ? statusCode : 0;
    const duration = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0;
    counts.total += 1;
    if (status >= 500 && status <= 599) counts.errors5xx += 1;
    else if (status >= 400 && status <= 499) counts.errors4xx += 1;
    if (duration > counts.maxDurationMs) counts.maxDurationMs = duration;
  } catch {
    /* 指标绝不能影响请求路径 */
  }
}

/** 当前指标快照；任何情况下不抛，所有值有限非负。 */
export function getHttpMetrics(): HttpMetrics {
  try {
    const total = Number.isFinite(counts.total) && counts.total > 0 ? counts.total : 0;
    const errors5xx = Number.isFinite(counts.errors5xx) && counts.errors5xx > 0 ? counts.errors5xx : 0;
    const errors4xx = Number.isFinite(counts.errors4xx) && counts.errors4xx > 0 ? counts.errors4xx : 0;
    const rawRate = total > 0 ? errors5xx / total : 0;
    const rate5xx = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 0;
    const maxDurationMs =
      Number.isFinite(counts.maxDurationMs) && counts.maxDurationMs > 0 ? counts.maxDurationMs : 0;
    return { total, errors5xx, errors4xx, rate5xx, maxDurationMs, eventLoopDelayMs: readEventLoopDelay() };
  } catch {
    return { total: 0, errors5xx: 0, errors4xx: 0, rate5xx: 0, maxDurationMs: 0, eventLoopDelayMs: zeroDelay() };
  }
}

/** 计数清零并把直方图 reset（若可用），供测试复位。 */
export function resetHttpMetrics(): void {
  counts.total = 0;
  counts.errors5xx = 0;
  counts.errors4xx = 0;
  counts.maxDurationMs = 0;
  try {
    histogram?.reset();
  } catch {
    /* 直方图复位失败不影响计数复位 */
  }
}
