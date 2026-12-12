/**
 * 流式数换行 —— 只保留 64KB 窗口，不把文件读进内存。
 *
 * 为什么单独成文件：`fs.read` 的前缀读也要给出真实 `lines.total`（工具头的
 * 不变式「事实字段不随 maxBytes 漂移」），但那条路径恰好不能整份读文件；
 * 计数逻辑放回工具内会把 `fs-read.tool.ts` 顶过行数棘轮（300 行）。
 */

import { open } from 'node:fs/promises';

export async function countNewlines(abs: string): Promise<number> {
  const handle = await open(abs, 'r');
  try {
    const chunk = Buffer.alloc(64 * 1024);
    let newlines = 0;
    for (;;) {
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
      if (bytesRead === 0) break;
      for (let i = 0; i < bytesRead; i += 1) if (chunk[i] === 0x0a) newlines += 1;
    }
    return newlines + 1; // 末行无换行也计入，与 split('\n').length 对齐
  } finally {
    await handle.close().catch(() => {});
  }
}