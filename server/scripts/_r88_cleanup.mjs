/**
 * 轮 88：清理白名单外产物目录 server/docs/review（本轮 vitest 报告曾落在此处，已搬到 docs/review/）。
 * 仅在本目录为空时删除，避免误删既有内容。
 */
import { readdirSync, rmdirSync, existsSync } from 'node:fs';
import path from 'node:path';

const dir = path.join(process.cwd(), 'docs', 'review');
if (!existsSync(dir)) {
  console.log('不存在，跳过:', dir);
} else {
  const left = readdirSync(dir);
  if (left.length === 0) {
    rmdirSync(dir);
    console.log('已删除空目录:', dir);
  } else {
    console.log('非空，未删除。剩余:', left.join(', '));
  }
}
