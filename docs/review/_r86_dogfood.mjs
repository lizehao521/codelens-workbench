/**
 * 轮 86 自用验用（§2 Dogfooding First）—— 用 CodeLens 自己的 ToolExecutor 入口
 * 真跑一次「执行器级写范围准入拒绝」，把读数落成痕迹文件。
 *
 * 不是单测：单测在 vitest 里跑（判据），这里是**产品入口真跑** —— 直接构造执行器、
 * 注入预算账本、发一次越界写，看预算账本的预扣是否真的被退回。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2] ?? '.';
const dist = path.resolve(root, 'server/dist/services/tools/executor.service.js');
const digestMod = path.resolve(root, 'server/dist/utils/digest.js');

const { ToolExecutor } = await import(pathToFileURL(dist).href);
const { argsDigest } = await import(pathToFileURL(digestMod).href);

const sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-dogfood-r86-'));
const order = [];
let refundCalls = 0;
const usage = { tokens: 0, costUnits: 0, toolCalls: 0, elapsedMs: 0 };

const budgetAuthority = {
  reserveForTool: async () => {
    order.push('reserve');
    usage.toolCalls += 1;
    return true;
  },
  refundForTool: async () => {
    order.push('refund');
    refundCalls += 1;
    usage.toolCalls = Math.max(0, usage.toolCalls - 1);
    return true;
  },
};

const rows = [];
const executor = new ToolExecutor({
  toolCalls: {
    insert: (r) => { rows.push(r); return r; },
    listBySession: () => rows,
    markRunning: () => undefined,
    markFinished: (id, patch) => {
      const r = rows.find((x) => x.id === id);
      if (r) Object.assign(r, patch);
    },
  },
  toolResults: { insert: (f) => ({ id: 'tr_1', created_at: Date.now(), ...f }) },
  approvals: { hasSessionGrant: () => false, requestApproval: async () => 'allow_once' },
  sse: { emit: () => undefined },
  sandboxRoot,
  writeScope: { allow: ['server/src'] },
  canRetry: () => false,
  onRetryConsumed: () => undefined,
  budgetAuthority,
});

const callId = 'dogfood_r86';
rows.push({
  id: 'tc_1', session_id: 'dogfood', message_id: 'm', call_id: callId,
  tool_name: 'fs_write', tool_wire_name: 'fs_write', display_name: 'fs_write',
  category: 'file', source: 'builtin', risk: 'medium', approval_mode: 'soft',
  channel: 'native', iteration: 1, args_json: '{}', args_digest: argsDigest({}),
  status: 'pending', error_kind: null, error_msg: null, result_ref: null,
  result_summary: null, truncated: 0, started_at: null, finished_at: null,
  duration_ms: null, created_at: Date.now(),
});

const args = { path: 'docs/leak.md', content: '越界写入尝试' };
const definition = {
  name: 'fs.write', wireName: 'fs_write', displayName: 'fs_write', category: 'file',
  description: 'dogfood', inputSchema: { type: 'object' },
  handler: async () => ({ ok: true, summary: '已写入' }),
  timeoutMs: 5000, risk: 'medium', approvalMode: 'soft', enabled: () => true,
  source: 'builtin', idempotent: true, maxResultChars: 100000,
};

const out = await executor.executeBatch([{
  toolCall: rows[0], definition, args, digest: argsDigest(args),
  verdict: { risk: 'low', approvalMode: 'none' }, channel: 'native', iteration: 1,
}]);

const outcome = out.get(callId);
const lines = [
  '# 轮 86 自用验用痕迹（R85-C1 · 执行器级写范围准入拒绝的预扣退回）',
  `入口: ToolExecutor.executeBatch（server/dist/services/tools/executor.service.js）`,
  `场景: writeScope.allow=[server/src] 下写 docs/leak.md（越界）`,
  `status          = ${outcome?.status}`,
  `errorKind       = ${outcome?.errorKind}`,
  `notExecuted     = ${String(outcome?.notExecuted)}`,
  `summary         = ${outcome?.summary}`,
  `预算调用顺序    = ${order.join(' -> ')}`,
  `refundForTool 次数 = ${refundCalls}`,
  `预扣后 usage.toolCalls = ${usage.toolCalls}（应为 0：预扣已退回）`,
  `tool_calls 审计行 error_kind = ${rows[0].error_kind} / status = ${rows[0].status}`,
  '',
  `结论: ${outcome?.notExecuted === true && refundCalls === 1 && order.join(',') === 'reserve,refund' ? 'PASS —— 越界被拒且预扣退回，预算未被未发生的写吃掉' : 'FAIL —— 预扣未退回'}`,
];

console.log(lines.join('\n'));
if (process.argv[3]) {
  const { writeFileSync } = await import('node:fs');
  writeFileSync(process.argv[3], `${lines.join('\n')}\n`, 'utf8');
  console.log(`-- 痕迹已落盘: ${process.argv[3]}`);
}
rmSync(sandboxRoot, { recursive: true, force: true });
