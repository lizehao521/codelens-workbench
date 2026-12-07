/**
 * RSI 任务选择与模式标签
 */

import type { TaskMode } from './types.js';
import { TASKS, SELF_TASKS, BEHAVIOR_TASKS, FORGE_TASKS, CODE_TASKS, AUTO_TASK } from './config';

/**
 * 根据模式选择任务列表
 */
export function getTasks(mode: TaskMode, onlyIdx: number | null): string[] {
  switch (mode) {
    case 'auto':
      return [AUTO_TASK];
    case 'code':
      return CODE_TASKS;
    case 'forge':
      return FORGE_TASKS;
    case 'depth':
      return onlyIdx !== null
        ? [BEHAVIOR_TASKS[onlyIdx % BEHAVIOR_TASKS.length]!]
        : BEHAVIOR_TASKS;
    case 'self':
      return SELF_TASKS;
    case 'propose':
      return []; // 扩题模式单独处理
    default:
      return TASKS;
  }
}

/**
 * 获取模式标签
 */
export function getModeLabel(mode: TaskMode): string {
  switch (mode) {
    case 'auto': return '自选任务：按读数挑目标';
    case 'code': return '代码修复：固定评测通过率';
    case 'forge': return '造工具：能力生命周期';
    case 'depth': return '深度自证：行为断言';
    case 'self': return '自改进：补测试';
    case 'propose': return '扩题：检索 + 提案';
    default: return '演示任务';
  }
}
