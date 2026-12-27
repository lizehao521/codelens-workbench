// 轮 89 · R89-C1 自用验用（按 §2：经真实入口跑一次 + 留痕）
// 走的是生产路径：writeScopeFor（生产判定函数）判越界 → 账本落盘 → 读回账本确认。
// 痕迹输出到 docs/review/round89-dogfood.txt。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');

// 生产构建产物（dist）—— 走 dist 才是「真实入口」，不是测源码
const modPath = path.join(repo, 'server', 'dist', 'services', 'agent', 'write-guard.js');
const { writeScopeFor } = await import('file://' + modPath.replace(/\\/g, '/'));

const out = [];
out.push('=== R89-C1 自用验用 · writeScopeFor 越界拒绝落账 ===');
out.push('入口：' + modPath);
out.push('调用方式：writeScopeFor(relPath, allowedPrefixes, logPath) —— 生产判定函数 + 显式账本路径');
out.push('');

const dir = mkdtempSync(path.join(tmpdir(), 'r89-dogfood-'));
const log = path.join(dir, 'service-audit.jsonl');

const cases = [
  { rel: 'server/tests/x.ts', allow: ['server/src'], note: '越界（前缀不在范围内）' },
  { rel: '../../etc/passwd', allow: ['server/src'], note: '上跳段（..）越界' },
  { rel: 'server/src/a.ts', allow: ['server/src'], note: '范围内放行（对照：不得写账）' },
  { rel: 'server/tests/y.ts', allow: undefined, note: '未声明范围（对照：不得写账）' },
];

for (const c of cases) {
  const v = writeScopeFor(c.rel, c.allow, log);
  out.push(`  ${c.note} :: rel=${c.rel} allow=${JSON.stringify(c.allow)} → allowed=${v.allowed}`);
  if (!v.allowed) out.push('      reason = ' + String(v.reason).slice(0, 90));
}

out.push('');
let raw = '';
try {
  raw = readFileSync(log, 'utf8');
} catch {
  raw = '';
}
const lines = raw.split('\n').filter((l) => l.trim().length > 0);
out.push('账本行数 = ' + lines.length + '（期望 2：只有 2 条越界被记账，2 条对照不记）');
for (const l of lines) {
  const r = JSON.parse(l);
  out.push('  账本行：event=' + r.event + ' actor=' + r.actor + ' detail.relPath=' + (r.detail?.relPath ?? '?'));
}
out.push('');
out.push('判定：' + (lines.length === 2 ? 'PASS —— 越界拒绝落账、放行不误记' : 'FAIL'));

rmSync(dir, { recursive: true, force: true });

const text = out.join('\n') + '\n';
writeFileSync(path.join(repo, 'docs', 'review', 'round89-dogfood.txt'), text, 'utf8');
console.log(text);
process.exit(lines.length === 2 ? 0 : 1);
