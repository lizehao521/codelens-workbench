// 轮 89 · R82-C3 立项前事实（纯读）
// 目的：确认「scope 越界拒绝」在生产侧是否已有可用的写白名单内账本通道。
import fs from 'node:fs';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(repo, p), 'utf8');

const out = [];

// 1) appendServiceAudit 的签名与 env 覆盖
const sal = read('server/src/services/rsi/service-audit-log.ts');
out.push('service-audit 有 SERVICE_AUDIT_LOG_PATH 覆盖 = ' + /SERVICE_AUDIT_LOG_PATH/.test(sal));
out.push('service-audit 默认路径落 .self-upgrade = ' + /\.self-upgrade/.test(sal));
out.push('service-audit 签名 = ' + (sal.match(/export function appendServiceAudit\([\s\S]{0,200}?\)/) ?? [''])[0].replace(/\s+/g, ' '));

// 2) 生产调用方数量（决定「接线」是否是已有惯例）
let prodCallers = 0;
const prodDirs = ['server/src'];
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.ts')) files.push(p);
  }
})(path.join(repo, 'server/src'));
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  const n = (s.match(/appendServiceAudit\(/g) ?? []).length;
  if (n > 0) {
    prodCallers += n;
    out.push('  caller ' + path.relative(repo, f) + ' x' + n);
  }
}
out.push('appendServiceAudit 生产调用点合计 = ' + prodCallers);

// 3) write-guard 的写闸拒绝面：gateRejectionOutcome 有 3 个生产调用点
const wg = read('server/src/services/agent/write-guard.ts');
out.push('gateRejectionOutcome 导出 = ' + /export function gateRejectionOutcome/.test(wg));
out.push('GATE_REJECTION_KIND = ' + (wg.match(/GATE_REJECTION_KIND[\s\S]{0,160}?\};/) ?? [''])[0].replace(/\s+/g, ' '));

// 4) 行数棘轮上限（write-guard 是否只许降）
const ratchet = JSON.parse(read('scripts/file-size-baseline.json') ?? '{}');
const wgKey = Object.keys(ratchet).find((k) => k.includes('write-guard'));
out.push('write-guard 棘轮键 = ' + wgKey);
if (wgKey) out.push('write-guard 棘轮上限 = ' + JSON.stringify(ratchet[wgKey]));

// 5) scope 越界拒绝在生产侧是否已有任何「落账」痕迹（tool_calls.error_kind 是唯一一路）
const exec = read('server/src/services/tools/executor.service.ts');
out.push('executor 是否 import service-audit = ' + /service-audit/.test(exec));
out.push('executor 是否 import agent-feedback = ' + /agent-feedback/.test(exec));

console.log(out.join('\n'));
