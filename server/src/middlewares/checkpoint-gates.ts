/**
 * 工作区快照双重闸门（批次 3.2 · F-17）：能力开关 + 回滚确认头。
 *
 * 闸门顺序固定为「先能力、后确认」：能力都没开时，用户填什么都没意义，
 * 先说清楚「这个能力不存在」。两条 rollback 写端点要求显式确认头
 * `x-codelens-confirm: rollback`——回滚会覆盖工作区文件，等于要求操作者本人确认。
 *
 * 本模块是常量、判定与 HTTP 中间件的单一来源；checkpoints.controller.ts
 * re-export 常量并复用同一判定，保证路由挂载与 controller 直调行为逐字节等价。
 * 响应体与 HEAD 完全一致（409 / 400 手写错误壳，不引入 AppError，不改错误码）。
 */

import type { RequestHandler, Response } from 'express';

/** 回滚确认头：值必须严格等于它（trim 后），否则视为未确认。 */
export const ROLLBACK_CONFIRM_HEADER = 'x-codelens-confirm';
export const ROLLBACK_CONFIRM_VALUE = 'rollback';

/**
 * 共享闸门判定：命中任一闸门即写入响应并返回 true（已响应），否则返回 false。
 * 调用方传 `confirmHeader` 键即表示要检查确认头（值可为 undefined，代表缺头）。
 */
export function checkpointGatesBlocked(
  opts: { enabled: boolean; confirmHeader?: string | string[] },
  res: Response,
): boolean {
  if (!opts.enabled) {
    res.status(409).json({
      enabled: false,
      error: {
        code: 'CAPABILITY_DISABLED',
        message: 'CHECKPOINT_ENABLED 未开启',
        hint: '在 server/.env 设置 CHECKPOINT_ENABLED=1 后重启服务即可启用工作区快照',
      },
    });
    return true;
  }
  if ('confirmHeader' in opts) {
    const raw = opts.confirmHeader;
    const confirm = Array.isArray(raw) ? raw[0] : raw;
    if (typeof confirm !== 'string' || confirm.trim() !== ROLLBACK_CONFIRM_VALUE) {
      res.status(400).json({
        error: {
          code: 'CONFIRM_HEADER_REQUIRED',
          message: `需要显式头 ${ROLLBACK_CONFIRM_HEADER}: ${ROLLBACK_CONFIRM_VALUE} 以确认回滚`,
        },
      });
      return true;
    }
  }
  return false;
}

/** 仅确认头闸门：挂在两条 rollback POST（能力闸门之后）。 */
export function requireConfirmHeader(): RequestHandler {
  return function confirmHeaderGate(req, res, next) {
    if (checkpointGatesBlocked({ enabled: true, confirmHeader: req.headers[ROLLBACK_CONFIRM_HEADER] }, res)) return;
    next();
  };
}

/** 组合闸门：默认只判能力；confirm=true 时按「先能力、后确认头」顺序判定。 */
export function requireCheckpointGates(
  isEnabled: () => boolean,
  opts: { confirm?: boolean } = {},
): RequestHandler {
  return function checkpointGates(req, res, next) {
    const gateOpts = opts.confirm
      ? { enabled: isEnabled(), confirmHeader: req.headers[ROLLBACK_CONFIRM_HEADER] }
      : { enabled: isEnabled() };
    if (checkpointGatesBlocked(gateOpts, res)) return;
    next();
  };
}
