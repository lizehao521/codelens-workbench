/**
 * R90-C1 自用验用（走**生产构建产物** server/dist，不走源码）。
 * 用法（cwd=server）：node scripts/_r90_dogfood.mjs
 * 验什么：写范围锁越界被拒时，账本**真的落到白名单内路径**（codelens-run/），
 *         且放行/未声明范围时不误记。四条路径真跑，读账本行数对账。
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { fsWriteTool } = await import('../dist/tools/builtin/fs-write.tool.js');
const { defaultScopeAuditLogPath } = await import('../dist/services/agent/write-guard.js');

const sandbox = mkdtempSync(path.join(tmpdir(), 'r90-dogfood-'));
const audit = path.join(sandbox, 'scope-audit.jsonl');
const ctx = (allow) => ({
  sessionId: 'r90-dogfood',
  toolCallId: 't',
  callId: 'c',
  iteration: 1,
  sandboxRoot: sandbox,
  signal: new AbortController().signal,
  reportProgress: () => {},
  writeScope: { allow, auditLogPath: audit },
});
const lines = () => (existsSync(audit) ? readFileSync(audit, 'utf8').split('\n').filter((l) => l.trim()) : []);

const results = [];
const rec = (name, ok, note) => results.push({ name, ok, note });

// ① 越界 → 拒 + 账本 1 行
let n = lines().length;
let out = await fsWriteTool.handler({ operation: 'create', path: 'outside/x.ts', content: 'x' }, ctx(['server/src']));
rec('① 越界被拒 + 落账 1 行', out.ok === false && lines().length === n + 1, `allowed=${out.ok} 账本 ${n}→${lines().length}`);

// ② 范围内放行 → 不写账
n = lines().length;
out = await fsWriteTool.handler({ operation: 'create', path: 'server/src/ok.ts', content: 'x' }, ctx(['server/src']));
rec('② 范围内放行 + 不误记', out.ok === true && lines().length === n, `allowed=${out.ok} 账本 ${n}→${lines().length}`);

// ③ 未声明写范围（自由对话）→ 放行 + 不写账
n = lines().length;
out = await fsWriteTool.handler({ operation: 'create', path: 'any/where/y.ts', content: 'x' }, {
  sessionId: 'r90-dogfood', toolCallId: 't2', callId: 'c2', iteration: 1, sandboxRoot: sandbox,
  signal: new AbortController().signal, reportProgress: () => {},
});
rec('③ 未声明范围放行 + 不误记', out.ok === true && lines().length === n, `allowed=${out.ok} 账本 ${n}→${lines().length}`);

// ④ 上跳段越界 → 拒（由 path-jail 在写范围锁之前拦下，因此**不**落范围锁的账）
n = lines().length;
out = await fsWriteTool.handler({ operation: 'create', path: '../../etc/passwd', content: 'x' }, ctx(['server/src']));
rec('④ 上跳段被拒 + 不落范围锁账', out.ok === false && lines().length === n, `allowed=${out.ok} 账本 ${n}→${lines().length}`);

// ⑤ 默认账本路径必须落在写白名单内（不得是 .self-upgrade/ 禁写区）
const def = defaultScopeAuditLogPath();
rec('⑤ 默认账本路径不在禁写区', !def.includes('.self-upgrade') && def.replace(/\\/g, '/').includes('codelens-run'), def);

console.log('--- R90-C1 自用验用（生产构建产物 dist/）---');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name} :: ${r.note}`);
const allOk = results.every((r) => r.ok);
// 先把账本行数读进变量：下面 rmSync 会把文件删掉，再读就恒为 0（会造出假 FAIL）。
const ledgerLines = lines().length;
const pass = allOk && ledgerLines === 1;
console.log(`\n账本行数 = ${ledgerLines}（期望 1：恰好 1 条越界被记，2 条对照不误记，上跳段由 jail 先拦不落范围锁账）`);
console.log(pass ? 'RESULT: PASS' : 'RESULT: FAIL');
try {
  rmSync(sandbox, { recursive: true, force: true });
} catch {
  /* best-effort */
}
process.exit(pass ? 0 : 1);
