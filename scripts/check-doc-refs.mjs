#!/usr/bin/env node
/**
 * check-doc-refs.mjs — 手册入库引用机检（轮 68 · R68-C1 · v4.1 V4 闸）
 *
 * 只做三件事（只读）：
 *   1. docs/prompt-book/CODELENS-EVOLUTION-PLAYBOOK-v4.1.md 存在，且与源附件
 *      codelens-run/prompt-v41.md 逐字节一致（34071 bytes / sha256 钉死）；
 *   2. 手册正文里的相对链接（附录 A 下游引用表）全部可解析到真实文件；
 *   3. 账本已按八列口径登记本轮手册行（v4.1 手册入库 · 轮 68）。
 * 退出码：0 通过 / 1 引用或字节不一致 / 2 文件缺失。
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DST = path.join(ROOT, 'docs', 'prompt-book', 'CODELENS-EVOLUTION-PLAYBOOK-v4.1.md');
const SRC = path.join(ROOT, 'codelens-run', 'prompt-v41.md');
const EXPECTED_SHA = '9fbd5615497df707b80034b4c9f656635cb4f2ee7c9d348ed9d7cfe2d8e47066';

if (!existsSync(DST)) { console.error('[ERR] 手册未入库：' + DST); process.exit(2); }
const dst = readFileSync(DST);
const sha = createHash('sha256').update(dst).digest('hex');
let failures = 0;
if (dst.length !== 34071 || sha !== EXPECTED_SHA) {
  failures += 1;
  console.error(`[FAIL] 手册字节漂移：bytes=${dst.length} sha256=${sha}`);
} else {
  console.log('[PASS] 手册 34071 bytes / sha256 与执行单一致');
}
if (existsSync(SRC) && !readFileSync(SRC).equals(dst)) {
  failures += 1;
  console.error('[FAIL] 手册与源附件 codelens-run/prompt-v41.md 不逐字节一致');
}

const text = dst.toString('utf8');
const links = [...text.matchAll(/\]\((\.\.[^)]+)\)/g)].map((m) => m[1]);
for (const l of links) {
  const resolved = path.posix.normalize(path.posix.join('docs/prompt-book', l));
  if (!existsSync(path.join(ROOT, resolved))) {
    failures += 1;
    console.error(`[FAIL] 引用不可解析：${l} -> ${resolved}`);
  }
}
console.log(`[INFO] 下游相对引用 ${links.length} 条`);

const ledger = readFileSync(path.join(ROOT, 'CAPABILITY-LEDGER.md'), 'utf8');
if (!ledger.includes('CODELENS-EVOLUTION-PLAYBOOK-v4.1.md') || !ledger.includes('v4.1 手册入库')) {
  failures += 1;
  console.error('[FAIL] 账本缺「v4.1 手册入库（轮 68）」登记行');
} else {
  console.log('[PASS] 账本已登记手册行');
}

if (failures === 0) console.log('[PASS] check:doc-refs 全部通过');
process.exit(failures ? 1 : 0);