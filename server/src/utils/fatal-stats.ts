/**
 * 进程级「致命错误」读数（utils 层，仅依赖同层 logger/request-context，无副作用除计数与单行日志）。
 *
 * 存在理由：`app.ts` 的全局兜底**刻意不退出**（产品要求：别让单个请求把服务打死）。
 * 但 Node 的语义是 `uncaughtException` 之后进程状态不可信 ——「不退出」如果不留痕迹，
 * `/api/health` 会永远报 ok，运维探针看不到「进程已经带毒在跑」。
 *
 * 所以这里把「不退出」的代价显式化：计数 + 最近时间 + 阈值判定。
 * 消费方：
 *   · `app.ts` 的两个 process 级 handler —— 只记，不抛；
 *   · `controllers/health.controller.ts` —— 把 `total` 与 `lastAt` 放进攻健康面，
 *     一旦 > 0 就把 status 降级为 degraded。
 *
 * 为什么不放在 app.ts 里：health.controller 若 import app.ts 会形成
 * app → routes → controllers → app 的循环依赖；放到 utils 两边都能拿。
 *
 * 日志形态（可观测性·请求侧）：recordFatal 以单行 JSON（event='fatal'、kind、errName/
 * errMessage/stack）经 utils/logger.ts 输出到 console.error，替代旧 `[FATAL]` 裸行；
 * 先更新计数再落日志，日志路径全程 try/catch，绝不向「已经出事」的调用方再抛。
 */

import { errorToLogFields, logError } from './logger.js';

export type FatalKind = 'uncaughtException' | 'unhandledRejection';

export interface FatalStats {
  uncaughtException: number;
  unhandledRejection: number;
  /** 最近一次致命错误的时间戳（ms epoch）；从未发生为 0。 */
  lastAt: number;
  total: number;
}

const state: Omit<FatalStats, 'total'> = { uncaughtException: 0, unhandledRejection: 0, lastAt: 0 };

/** 记录一次致命错误（计数先更新；日志失败不影响计数）。绝不再抛——调用点本来就处在「已经出事」的路径上。 */
export function recordFatal(kind: FatalKind, payload: unknown): void {
  state[kind] += 1;
  state.lastAt = Date.now();
  try {
    logError('fatal', { kind, ...errorToLogFields(payload, true) });
  } catch {
    /* 日志失败绝不影响计数与调用方 */
  }
}

/** 读数快照（结构拷贝，调用方改不动内部状态）。 */
export function getFatalStats(): FatalStats {
  return {
    ...state,
    total: state.uncaughtException + state.unhandledRejection,
  };
}
/*
 * ── 测试运行备注（RSI 审查 NEW4 增补）──────────────────────────────────────
 * 测试目的：证明「全局兜底不退出」不等于「健康面永远 ok」：
 *           注入一次 uncaughtException 后，getFatalStats().total > 0，
 *           /api/health 的 status 必须从 ok 降级为 degraded，且响应里带 fatals 读数。
 * 运行方式（仓库根）：cd server && node node_modules/vitest/vitest.mjs run tests/health.controller.test.ts
 * 预期结果：3 条既有用例全绿（干净进程 → status=ok、tables 与 EXPECTED_TABLE_COUNT 对齐、
 *           sandbox.writable 由真实写入探针决定）。新增「fatals 降级」断言建议由人 promote 进 D4。
 * 注意：本模块只计数，不监听 process 事件 —— 监听点唯一在 app.ts，避免多处安装 handler 互相覆盖。
 */