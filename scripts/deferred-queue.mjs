#!/usr/bin/env node
/**
 * deferred-queue.mjs —— 到期日队列（只读派生）的生成与核验 · C 阶段（N-C4 延伸）· attribution=human。
 *
 * 为什么要有它：44 条 deferred 的到期日排队目前只活在 check-defects 的内存 byDate 里；台账行序
 * 按入库时间排（R6-C4@01-22 在第 10 行，排在 01-08 整块之前），人眼对不出「今天该看谁」。
 * 本脚本把队列固化为 `docs/review/deferred-queue.md`：口径复用 lib/defect-liability.mjs，
 * 不改台账历史行、不预填复核记录、不改松 D5/D10 任何判据。
 *
 * 用法：node scripts/deferred-queue.mjs [--write|--check] [--today=YYYY-MM-DD] [--root=<dir>]
 * 退出码：0 = 写出成功 / 核验一致；1 = 核验不一致或读台账失败；2 = 前置不可得。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gateRootOrExit } from './lib/gate-root.mjs';
import { QUEUE_PATH, checkQueue, renderQueue } from './lib/deferred-queue.mjs';

const ROOT = gateRootOrExit(process.argv, import.meta.url, 1, 'deferred-queue');
const LEDGER = 'docs/review/defects.jsonl';
const argToday = process.argv.find((a) => a.startsWith('--today='));
const localDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TODAY = argToday ? argToday.slice('--today='.length) : localDate(new Date());
const mode = process.argv.includes('--write') ? 'write' : 'check';
const ledgerPath = join(ROOT, LEDGER);
const queuePath = join(ROOT, QUEUE_PATH);

if (!existsSync(ledgerPath)) {
  console.error(`[UNEXEC] 台账不存在：${LEDGER}`);
  process.exit(2);
}
let rows = [];
try {
  rows = readFileSync(ledgerPath, 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));
} catch (err) {
  console.error(`[FAIL] 台账解析失败：${String(err.message).slice(0, 80)}`);
  process.exit(1);
}

const rendered = renderQueue(rows, TODAY);
const summary = `${rendered.total} 条 / ${rendered.dates} 个到期日（最早 ${rendered.first}，最晚 ${rendered.last}）`;

if (mode === 'write') {
  mkdirSync(dirname(queuePath), { recursive: true });
  writeFileSync(queuePath, `${rendered.text}\n`, 'utf8');
  console.log(`[PASS] 已写出 ${QUEUE_PATH}：${summary}`);
  process.exit(0);
}

const existing = existsSync(queuePath) ? readFileSync(queuePath, 'utf8') : null;
const cmp = checkQueue(existing, rendered.text);
if (cmp.ok) {
  console.log(`[PASS] 队列一致：${summary}`);
  process.exit(0);
}
console.log(`[FAIL] ${QUEUE_PATH} ${cmp.reason}`);
process.exit(1);
