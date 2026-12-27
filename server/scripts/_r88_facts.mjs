/**
 * 轮 88 事实探针：查清 R83-C1 的当前事实面。
 * 只读，不改任何生产代码。输出 4 段读数。
 */
import { readFileSync } from 'node:fs';

const wg = readFileSync('src/services/agent/write-guard.ts', 'utf8');
const fsw = readFileSync('src/tools/builtin/fs-write.tool.ts', 'utf8');
const loop = readFileSync('src/services/agent/agent-loop.service.ts', 'utf8');

function count(hay, needle) {
  let n = 0;
  let i = 0;
  for (;;) {
    const j = hay.indexOf(needle, i);
    if (j < 0) break;
    n += 1;
    i = j + needle.length;
  }
  return n;
}

console.log('--- 1. gateWriteCall 内 relPath/allowedPrefixes 的读点 ---');
console.log('write-guard.ts 中 input.relPath 出现次数:', count(wg, 'input.relPath'));
console.log('write-guard.ts 中 input.allowedPrefixes 出现次数:', count(wg, 'input.allowedPrefixes'));

console.log('--- 2. fs-write.tool.ts 生产调用是否传 relPath/allowedPrefixes ---');
console.log('fs-write.tool.ts 中 relPath 出现次数:', count(fsw, 'relPath'));
console.log('fs-write.tool.ts 中 allowedPrefixes 出现次数:', count(fsw, 'allowedPrefixes'));
console.log('fs-write.tool.ts 中 writeScope 出现次数:', count(fsw, 'writeScope'));
console.log('fs-write.tool.ts 中 writeScopeFor 出现次数:', count(fsw, 'writeScopeFor'));

console.log('--- 3. agent-loop 是否传写范围 ---');
console.log('agent-loop.service.ts 中 writeScope 出现次数:', count(loop, 'writeScope'));
console.log('agent-loop.service.ts 中 writeScopeFor 出现次数:', count(loop, 'writeScopeFor'));
console.log('agent-loop.service.ts 中 relPath 出现次数:', count(loop, 'relPath'));

console.log('--- 4. 全仓生产代码（server/src）中 allowedPrefixes 出现 ---');
console.log('(由 grep 另行核对，见 round88 记录)');
