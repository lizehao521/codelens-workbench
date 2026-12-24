import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
const root = 'C:/Users/Admin/Desktop/codelens-workbench';
const path = join(root, 'CAPABILITY-LEDGER.md');
const src = readFileSync(path, 'utf8');
const bak = join(root, 'codelens-run/backups', '2026-12-23T10-16-00__CAPABILITY-LEDGER.md.guardian-r36.bak');
copyFileSync(path, bak);

const BT = '`';
const edits = [
  // 1. 最近扫描标题
  ['> 最近扫描：**2026-12-23（轮 35 · token + 治理：熔断接线 + 装配漏传修复 + 预扣退款 + 压缩摘要计数）**　工具 30 注册',
   '> 最近扫描：**2026-12-23（轮 36 · token + 治理：硬限瘦身计入 tools schema + partialUsage 熔断采样 + 执行抛错退款）**　工具 30 注册'],
  // 2. 全量测试
  ['> 全量测试：504 文件 / 3988 用例全绿（2026-12-23）。',
   '> 全量测试：507 文件 / 3997 用例全绿（2026-12-23）。'],
  // 3. §1 生产调用点
  ['+ **R35-C3 未执行退回**：' + BT + 'executeBatch' + BT + ' ' + BT + 'refundForTool' + BT + '；' + BT + 'delegateBudget' + BT + '（委托）仍无生产调用点（休眠）',
   '+ **R35-C3 未执行退回**：' + BT + 'executeBatch' + BT + ' ' + BT + 'refundForTool' + BT + '；+ **R36-C2 partialUsage 采样**：' + BT + 'runTurn' + BT + ' catch 的 partial 分支同行 ' + BT + 'noteTurnTokens' + BT + '（中途已计费断流/中止也进熔断窗口）+ **R36-C3 抛错退款**：' + BT + 'executeBatch' + BT + ' 的 ' + BT + 'executeOne' + BT + ' ' + BT + '.catch' + BT + ' → ' + BT + 'refundForTool' + BT + ' + rethrow（无结算结局不悬空扣费）；' + BT + 'delegateBudget' + BT + '（委托）仍无生产调用点（休眠）'],
  // 4. §1 判据清单
  ['+ ' + BT + 'tests/governance-budget-prereserve-refund.test.ts' + BT + ' 4 例（未执行退 / 已执行不退 / 夹取 / fail-closed）',
   '+ ' + BT + 'tests/governance-budget-prereserve-refund.test.ts' + BT + ' 4 例（未执行退 / 已执行不退 / 夹取 / fail-closed）+ **R36 三判据**：' + BT + 'tests/context-budget-tools.test.ts' + BT + ' 6 例（applyContextBudget 透传 tools 同口径 / 超大 tools 如实 > limit / buildView overBudget 真 / 不传 tools 旧口径）+ ' + BT + 'tests/token-velocity-partial-usage.test.ts' + BT + ' 2 例（e2e hang+abort → partialUsage 采样 → open / 静态护栏）+ ' + BT + 'tests/governance-budget-throw-refund.test.ts' + BT + ' 1 例（executeOne 抛错 → 退款 + reject 不变）'],
  // 5. §4 protected 核对器
  ['轮 35 11 路径核对 **0/11**（baseline 745）',
   '轮 35 11 路径核对 **0/11**（baseline 745）；轮 36 7 路径核对 **0/7**（baseline 749）'],
  // 6. §4 vitest 汇总
  ['504 文件 / 3988 用例（轮 35 验收）',
   '504 文件 / 3988 用例（轮 35 验收）；507 文件 / 3997 用例（轮 36 验收）'],
  // 7. §4 重锚
  ['轮 35 ' + BT + '--check' + BT + '：基线 745 / 现扫 749，drift 0 / missing 0 / added **4**（轮 35 新增 4 判据，提案待 guardian）',
   '轮 35 ' + BT + '--check' + BT + '：基线 745 / 现扫 749，drift 0 / missing 0 / added **4**（轮 35 新增 4 判据，提案待 guardian）；轮 36 ' + BT + '--check' + BT + '：基线 749 / 现扫 752，drift 0 / missing 0 / added **3**（轮 36 新增 3 判据，提案待 guardian）'],
  // 8. §4 棘轮
  ['轮 35 门禁实跑（1236/1236 达标 / 0 越线；agent-loop 1543/1543、executor 753/754、context-manager 293/300）',
   '轮 35 门禁实跑（1236/1236 达标 / 0 越线；agent-loop 1543/1543、executor 753/754、context-manager 293/300）；轮 36 门禁实跑（1239/1239 达标 / 0 越线；agent-loop 1543/1543、executor 753/754、context-manager 293/300）'],
  // 9. §5 标题 + 轮 36 段
  ['## 5. 巡检结论（轮 35 · token + 治理：熔断接线 + 装配漏传修复 + 预扣退款 + 压缩摘要计数）',
   '## 5. 巡检结论（轮 36 · token + 治理：硬限瘦身计入 tools schema + partialUsage 熔断采样 + 执行抛错退款）\n\n- **轮 36 段（R36-C1..C4）**：**硬限瘦身计入 tools schema（R36-C1）** —— ' + BT + 'applyContextBudget' + BT + ' 增 ' + BT + 'options.tools' + BT + ' 两处透传 + ' + BT + 'buildView' + BT + ' ' + BT + '{ tools }' + BT + '（此前瘦身后抹掉 tools → overBudget 恒假）；判据 ' + BT + 'tests/context-budget-tools.test.ts' + BT + ' 6 例（红 4 → 绿 6）。**partialUsage 熔断采样（R36-C2）** —— ' + BT + 'runTurn' + BT + ' catch 的 partial 分支同行 ' + BT + 'noteTurnTokens' + BT + '（agent-loop 零净增行）；判据 ' + BT + 'tests/token-velocity-partial-usage.test.ts' + BT + ' 2 例（红 2 → 绿 2）。**executeOne 抛错退款（R36-C3）** —— ' + BT + 'executeBatch' + BT + ' ' + BT + '.catch' + BT + ' → ' + BT + 'refundForTool' + BT + ' + rethrow（executor 零净增行）；判据 ' + BT + 'tests/governance-budget-throw-refund.test.ts' + BT + ' 1 例（红 1 → 绿 1）。全量 507 文件 / 3997 用例全绿；详见 ' + BT + 'docs/review/round36-token-governance.md' + BT + '。'],
  // 10. §6 治理预算维护
  ['**未执行必须退款（R35-C3）**：' + BT + 'ExecutionOutcome.notExecuted' + BT + ' → ' + BT + 'executeBatch' + BT + ' ' + BT + 'refundForTool' + BT + '（不得回退成「拒绝也扣」）',
   '**未执行必须退款（R35-C3）**：' + BT + 'ExecutionOutcome.notExecuted' + BT + ' → ' + BT + 'executeBatch' + BT + ' ' + BT + 'refundForTool' + BT + '（不得回退成「拒绝也扣」）；**熔断采样含 partialUsage（R36-C2）**：' + BT + 'runTurn' + BT + ' catch 的 partial 分支必须同行 ' + BT + 'noteTurnTokens' + BT + '（半途已计费断流/中止也进窗口）；**抛错也必须退款（R36-C3）**：' + BT + 'executeOne' + BT + ' 抛异常 → ' + BT + 'executeBatch' + BT + ' ' + BT + '.catch' + BT + ' → ' + BT + 'refundForTool' + BT + ' + rethrow（不得悬空扣费）'],
  // 11. §6 token 计量维护（新增行，插在消息计数维护前）
  ['- 消息计数维护（R32-C2）：**所有** ' + BT + 'messages.insert' + BT + ' 必须同款 ' + BT + 'sessions.bumpCounters(sessionId, 1, tokens)' + BT,
   '- token 计量维护（R36-C1）：' + BT + 'applyContextBudget(messages, hardLimit, { tools })' + BT + ' 必须把 provider tool schema 计入硬限估算（' + BT + 'estimateMessagesTokens(messages, options.tools)' + BT + ' 两处透传；不得再抹掉 tools → overBudget 恒假）；判据 ' + BT + 'server/tests/context-budget-tools.test.ts' + BT + '。\n- 消息计数维护（R32-C2）：**所有** ' + BT + 'messages.insert' + BT + ' 必须同款 ' + BT + 'sessions.bumpCounters(sessionId, 1, tokens)' + BT],
];

let out = src;
for (let i = 0; i < edits.length; i++) {
  const [o, n] = edits[i];
  const c = out.split(o).length - 1;
  if (c !== 1) { console.error('EDIT' + (i + 1) + ' count=' + c + ' anchor=' + o.slice(0, 50)); process.exit(1); }
  out = out.replace(o, n);
}
writeFileSync(path, out, 'utf8');
console.log('applied', edits.length, 'edits; backup=' + bak);
console.log('new lines=', out.split('\n').length);
