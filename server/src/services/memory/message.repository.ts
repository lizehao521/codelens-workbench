/**
 * Message repository 旧路径兼容 shim（批次 2.6 仓储收口）。
 * 唯一实现在 ../../repositories/message.repository.js；保留本路径供既有测试 import 与 C1 Memory 维度落点断言使用。
 */

export type {
  MessageRow,
  InsertMessageInput,
} from '../../repositories/message.repository.js';
export { MessageRepository } from '../../repositories/message.repository.js';
