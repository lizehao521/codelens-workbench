#!/usr/bin/env node
/**
 * 阻塞项登记账闸 · 只读（R142-C1 · 重新进化第二轮阶段③ · attribution=human）。
 *
 * 为什么要有它：B→A→C 与阶段① 已如实登记多项 UNEXEC，但散落在结论/主日志里，缺
 * 「每条阻塞如何恢复、由谁恢复、用什么命令复检」的集中可追踪账。本闸只核验账本格式与
 * 恢复纪律（字段齐备 / id 唯一 / 类型合法 / 已恢复必须带复检读数与日期 / blocked 不预填
 * 恢复结果），不改动 defects.jsonl 与 deferred-queue.md 的任何判定口径。
 *
 * 用法：node scripts/check-blocked-register.mjs [--check] [--json] [--root=<dir>]
 * 退出码：0 = PASS；1 = FAIL（缺字段 / 重复 id / 非法类型 / 悬空状态 / 预填结果）；
 *         2 = UNEXEC（账本缺失）。
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gateRootOrExit } from './lib/gate-root.mjs';
import { REGISTER_PATH, checkBlockedRegisterText, summarize } from './lib/blocked-register.mjs';

const ROOT = gateRootOrExit(process.argv, import.meta.url, 1, 'blocked-register');
const json = process.argv.includes('--json');
const registerPath = path.join(ROOT, REGISTER_PATH);

if (!existsSync(registerPath)) {
  process.stderr.write(`[UNEXEC] 阻塞项登记账不存在：${REGISTER_PATH}\n`);
  process.exit(2);
}

let text = '';
try {
  text = readFileSync(registerPath, 'utf8');
} catch (err) {
  process.stderr.write(`[UNEXEC] 阻塞项登记账读不到：${String(err.message).slice(0, 120)}\n`);
  process.exit(2);
}

const result = checkBlockedRegisterText(text);

if (json) {
  process.stdout.write(`${JSON.stringify({ ok: result.ok, total: result.total, problems: result.problems, entries: result.entries }, null, 2)}\n`);
} else if (result.ok) {
  process.stdout.write(`[PASS] blocked-register：${summarize(result)}\n`);
} else {
  process.stdout.write(`[FAIL] blocked-register：${result.problems.length} 处问题\n`);
  for (const p of result.problems) process.stdout.write(`  - ${p}\n`);
}
process.exit(result.ok ? 0 : 1);
