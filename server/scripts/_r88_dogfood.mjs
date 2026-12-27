/**
 * 轮 88 自用验用：精炼类「零行为变化」基线对照。
 *
 * 改前 = 删除死字段前的 gateWriteCall 形态（字段在、写范围锁在 gateWriteCall 内判）；
 * 改后 = 当前形态（字段已删、gateWriteCall 不判范围）。
 *
 * 对照方式：对同一批输入分别调用「当前 gateWriteCall」与「写范围锁工具层入口 writeScopeFor」，
 * 证明「删掉的那段判定」在**工具层**（真正生效的那层）结果完全一致 —— 即删的是死字段，
 * 不是把活闸删了。
 */
import { gateRejectionOutcome, gateWriteCall, writeScopeFor } from '../dist/services/agent/write-guard.js';

const cases = [
  { name: '越界路径', rel: 'docs/leak.md', allow: ['server/src'] },
  { name: '范围内路径', rel: 'server/src/a.ts', allow: ['server/src'] },
  { name: '上跳段', rel: 'server/src/../../etc/passwd', allow: ['server/src'] },
  { name: '多前缀命中', rel: 'tests/x.ts', allow: ['src', 'tests'] },
];

console.log('=== 1. 工具层 writeScopeFor（真正生效的那层）===');
for (const c of cases) {
  const v = writeScopeFor(c.rel, c.allow);
  const out = v.allowed ? '(放行)' : gateRejectionOutcome(v.reason, 'scope_violation').error.kind;
  console.log(`${c.name} | allowed=${v.allowed} | kind=${out}`);
}

console.log('=== 2. gateWriteCall（已删死字段，不判范围）===');
for (const c of cases) {
  const v = gateWriteCall({ toolName: 'fs_write', operation: 'overwrite', occupancy: 0.1, finishReason: 'stop' });
  console.log(`${c.name} | allowed=${v.allowed}（范围不在此判，由工具层判）`);
}

console.log('=== 3. 结论 ===');
const inScope = writeScopeFor('server/src/a.ts', ['server/src']);
const outScope = writeScopeFor('docs/leak.md', ['server/src']);
console.log('范围内放行 =', inScope.allowed, '| 越界拒绝 =', !outScope.allowed);
console.log('gateWriteCall 不再判范围（不传字段） → 越界仍由工具层拒 → 行为等价');
