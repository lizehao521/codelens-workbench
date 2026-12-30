/**
 * checkpoint 错误类型单一来源（自 `checkpoint.service.ts` 外置，保持引用唯一）。
 *
 * 强化的维度：**回滚安全网的可信信号**——工作区快照是「改坏了能退回去」的兜底，
 * 调用方靠错误 `code` / `instanceof` 区分「未启用跳过」「快照不存在」「路径越界拒绝」
 * 「清单损坏」，而不是把所有异常都当成通用 500。拆分时若各处自定义错误类会导致
 * `instanceof` 分裂；故 4 个类只在此定义一次，由 `checkpoint.service.ts` re-export，
 * `checkpoint-path-utils.ts` / `checkpoint-diff-utils.ts` 与本文件共同引用同一构造器。
 */
import { AppError } from '../../utils/errors.js';

/** 能力未启用。code 稳定，调用方据此决定「跳过」还是「报错」。 */
export class CheckpointDisabledError extends AppError {
  constructor(message = 'CHECKPOINT_DISABLED: CHECKPOINT_ENABLED 未开启') {
    super('CHECKPOINT_DISABLED', message, 409);
    this.name = 'CheckpointDisabledError';
  }
}

/** 快照 id 不存在。 */
export class CheckpointNotFoundError extends AppError {
  constructor(id: string) {
    super('CHECKPOINT_NOT_FOUND', `快照不存在: ${id}`, 404);
    this.name = 'CheckpointNotFoundError';
  }
}

/** 路径逃逸（`..` 穿越 / 绝对路径 / 指向工作区外的符号链接）。 */
export class CheckpointPathError extends AppError {
  constructor(message: string) {
    super('CHECKPOINT_PATH_ESCAPE', message, 400);
    this.name = 'CheckpointPathError';
  }
}

/** 清单损坏（DB 里的 manifest_json 解析不出来）。 */
export class CheckpointManifestError extends AppError {
  constructor(message = '快照清单不是合法 JSON') {
    super('CHECKPOINT_MANIFEST_INVALID', message, 500);
    this.name = 'CheckpointManifestError';
  }
}
