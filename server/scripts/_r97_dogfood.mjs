// 轮 97 自用验用（R97-C1 · 精炼类 = 基线对照 + 调用方回归）
// 走真实入口：writeScopeFor 的 4 条生产路径（fs-write.tool / write-intent / tool-forge）
// 对应输入，确认改形参名后判定语义逐条不变（越界拒 / 范围内放 / 上跳段拒 / 无前缀放行）。
import { writeFileSync, mkdirSync } from 'node:fs';
import { writeScopeFor, gateRejectionOutcome, gateWriteCall } from '../src/services/agent/write-guard.js';

const cases = [
  { name: '越界拒', args: ['server/tests/x.ts', ['server/src']], want: false },
  { name: '范围内放', args: ['server/src/a.ts', ['server/src']], want: true },
  { name: '上跳段拒', args: ['../../etc/passwd', ['server/src']], want: false },
  { name: '无前缀放行', args: ['anything/at/all.ts', undefined], want: true },
  { name: '空前缀放行', args: ['x', []], want: true },
  { name: '空串前缀不匹配', args: ['src/utilss/a.ts', ['src/utils']], want: false },
  { name: '同前缀放行', args: ['src/utils/a.ts', ['src/utils']], want: true },
];

const lines = [];
let fail = 0;
for (const c of cases) {
  const v = writeScopeFor(c.args[0], c.args[1]);
  const ok = v.allowed === c.want;
  if (!ok) fail++;
  lines.push(`${ok ? 'OK ' : 'FAIL'} ${c.name}: allowed=${v.allowed} (want ${c.want})`);
  if (!v.allowed) {
    const out = gateRejectionOutcome(v.reason, 'scope_violation');
    lines.push(`     -> code=${out.error.code} kind=${out.error.kind} retryable=${out.error.retryable}`);
    lines.push(`     -> reason=${String(v.reason).slice(0, 90)}`);
  }
}

// 闸门层不受影响（gateWriteCall 仍按 occupancy / finishReason 判定）
const g1 = gateWriteCall({ toolName: 'fs_write', operation: 'overwrite' });
const g2 = gateWriteCall({ toolName: 'fs_write', operation: 'overwrite', occupancy: 0.95 });
lines.push(`${g1.allowed === true ? 'OK ' : 'FAIL'} gateWriteCall 默认放行 = ${g1.allowed}`);
lines.push(`${g2.allowed === false ? 'OK ' : 'FAIL'} gateWriteCall 见顶拒绝 = ${g2.allowed}`);
if (g1.allowed !== true || g2.allowed !== false) fail++;

lines.push(`--- FAIL=${fail} / ${cases.length + 2} ---`);

try { mkdirSync('../docs/review', { recursive: true }); } catch { /* exists */ }
writeFileSync('../docs/review/round97-dogfood.txt', lines.join('\n') + '\n');
console.log(lines.join('\n'));
process.exit(fail === 0 ? 0 : 1);
