/**
 * 请求级异步上下文（可观测性 · 请求侧）。
 *
 * 用模块级单例 AsyncLocalStorage 承载 requestId：请求入口（requestIdMiddleware）
 * 通过 runWithRequestContext 建立上下文，下游任意深度的日志（utils/logger.ts）
 * 都能在不透传参数的情况下自动补齐 requestId。
 */

import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestContext {
  requestId: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** 在指定请求上下文中同步执行 fn；异步延续（await/timer）会沿用该上下文。 */
export function runWithRequestContext<T>(ctx: RequestContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

/** 读取当前异步上下文的 requestId；不在请求上下文/空值时返回 undefined。 */
export function getRequestId(): string | undefined {
  const store = storage.getStore();
  if (!store || typeof store.requestId !== 'string' || store.requestId.length === 0) return undefined;
  return store.requestId;
}
