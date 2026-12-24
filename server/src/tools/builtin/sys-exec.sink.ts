/**
 * sys.exec 的有界输出收集器（从 `sys-exec.tool.ts` 抽出：单一职责 + 可直接单测）。
 *
 * 三条不变式，每条都对应一个真实故障：
 *  1. **容量**：`text()` 的字节数 ≤ `limitBytes`（头 + 提示 + 尾三段之和）。
 *     否则「限流」本身会把观测撑爆，executor 再裁一次，尾部的退出码证据就没了。
 *  2. **边界**：头/尾的接缝必须落在 UTF-8 字符边界，中文/emoji 输出不得出现 U+FFFD。
 *  3. **复杂度**：`push` 摊还 O(1)。旧实现每块都 `Buffer.concat(tail, chunk)`，
 *     几十 MB 的 npm 日志会退化成 O(n²)，把事件循环拖死（表现为「工具超时」）。
 */

import { utf8TrimIncompleteHead, utf8TrimIncompleteTail } from '../../utils/utf8.js';

/** 截断提示占用的预留空间（保证 head+tail+提示 仍在 cap 内）。 */
export const TRUNCATE_NOTICE_RESERVE = 48;

export interface Sink {
  push: (chunk: Buffer) => void;
  text: () => string;
  readonly bytesTotal: number;
  readonly truncated: boolean;
}

/** 有界收集器：头部保一半、尾部保一半，中间省略并显式标记。 */
export function makeSink(limitBytes: number): Sink {
  const usable = Math.max(0, limitBytes - TRUNCATE_NOTICE_RESERVE);
  const headLimit = Math.ceil(usable / 2);
  const tailLimit = usable - headLimit;
  let head = Buffer.alloc(0);
  let tailChunks: Buffer[] = [];
  let tailBytes = 0;
  let total = 0;

  /** 尾部当前值（只在被折叠或读取时物化，避免每块都整段拷贝）。 */
  const tailSlice = (): Buffer => {
    const joined = tailChunks.length === 1 ? tailChunks[0]! : Buffer.concat(tailChunks);
    return joined.length > tailLimit ? joined.subarray(joined.length - tailLimit) : joined;
  };

  return {
    push(chunk: Buffer): void {
      total += chunk.length;
      let rest = chunk;
      if (head.length < headLimit) {
        const need = headLimit - head.length;
        head = Buffer.concat([head, rest.subarray(0, need)]);
        rest = rest.subarray(need);
      }
      if (rest.length === 0) return;
      tailChunks.push(rest);
      tailBytes += rest.length;
      // 折叠阈值取 4 倍：既让「每块一次 push」摊还 O(1)，又给单块留出余量。
      if (tailBytes > tailLimit * 4) {
        const folded = tailSlice();
        tailChunks = [folded];
        tailBytes = folded.length;
      }
    },
    text(): string {
      const tail = tailSlice();
      // 未截断（total ≤ usable）时 head + tail 覆盖全部字节：必须先拼回 Buffer 再解码。
      // 分开 toString 会把被 headLimit 切断的多字节字符在接缝处解码成 U+FFFD
      // （实测 makeSink(1000) + 798 字节中文：truncated=false 却出现替换符）。
      if (total <= usable) return Buffer.concat([head, tail]).toString('utf8');
      const headText = utf8TrimIncompleteTail(head).toString('utf8');
      const tailText = utf8TrimIncompleteHead(tail).toString('utf8');
      return `${headText}\n…已截断 ${total - usable} 字节…\n${tailText}`;
    },
    get bytesTotal(): number {
      return total;
    },
    get truncated(): boolean {
      return total > usable;
    },
  };
}