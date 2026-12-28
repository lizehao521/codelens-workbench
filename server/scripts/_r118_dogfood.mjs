/**
 * R118-C1 自用验用（精炼单 · 按 §5.5 内部增强分级：基线对照 + 调用方回归）。
 *
 * 走真实入口：`writeToBacklog` / `promoteAgentActionable` / `withBacklogLock`
 * （注入临时账本，不碰 `.self-upgrade/`）。
 *
 * 验什么：压缩注释与空白后，可观察行为与压缩前一致：
 *   ① 锁可用 → writeToBacklog 登记 1 条，回执非空，状态 = candidate；
 *   ② promoteAgentActionable 把 actionable 条目转正为 agent_actionable；
 *   ③ 锁被占住（新鲜锁）→ onLockTimeout 抛错 → 放弃写入（回执空、磁盘不变）；
 *   ④ withBacklogLock 直接调用 → deadline 耗尽仍 warn 一条（可观测痕迹）；
 *   ⑤ 陈旧锁回收语义不回归（ran=true / 锁文件清除）。
 */
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const mod = await import(pathToFileURL(path.resolve(HERE, '..', 'src', 'services', 'rsi', 'defect-registrar.ts')).href);
const store = await import(pathToFileURL(path.resolve(HERE, '..', 'src', 'services', 'rsi', 'backlog-store.ts')).href);

const { writeToBacklog, promoteAgentActionable } = mod;
const { withBacklogLock } = store;

const dir = mkdtempSync(path.join(tmpdir(), 'r118-dogfood-'));
const backlog = path.join(dir, 'backlog.json');
const lockPath = `${backlog}.lock`;

const defect = (over = {}) => ({
  id: `defect-r118-${Math.random().toString(36).slice(2, 8)}`,
  source: 'error',
  severity: 'high',
  symptom: 'R118 自用验用样例缺陷',
  location: 'run',
  evidence: 'E_R118: 验用样例',
  agentActionable: true,
  at: Date.now(),
  traceId: 'r118-dogfood',
  dedupKey: `error:run:E_R118-${Math.random().toString(36).slice(2, 6)}`,
  ...over,
});

const steps = [];
const read = () => JSON.parse(readFileSync(backlog, 'utf8'));

// ① 锁可用 → 登记
const ids = writeToBacklog([defect()], backlog);
const afterWrite = read();
steps.push({
  step: '① 锁可用 → writeToBacklog 登记',
  ids,
  entries: afterWrite.entries.length,
  status: afterWrite.entries[0]?.status,
  ok: ids.length === 1 && afterWrite.entries.length === 1 && afterWrite.entries[0].status === 'candidate',
});

// ② 转正
const promoted = promoteAgentActionable(backlog);
const afterPromote = read();
steps.push({
  step: '② promoteAgentActionable 转正',
  promoted,
  status: afterPromote.entries[0]?.status,
  ok: promoted === 1 && afterPromote.entries[0].status === 'agent_actionable',
});

// ③ 新鲜锁被占 → 放弃写入（不谎报）
writeFileSync(lockPath, '', 'utf8');
const beforeBlocked = readFileSync(backlog, 'utf8');
const t0 = Date.now();
let blockedThrew = false;
let blockedIds = null;
try {
  blockedIds = writeToBacklog([defect({ dedupKey: 'error:run:E_R118-BLOCKED' })], backlog);
} catch {
  blockedThrew = true;
}
const blockedMs = Date.now() - t0;
const afterBlocked = readFileSync(backlog, 'utf8');
steps.push({
  step: '③ 新鲜锁被占 → 放弃写入（回执不谎报）',
  blockedThrew,
  blockedIds,
  blockedMs,
  bytesUnchanged: beforeBlocked === afterBlocked,
  ok: blockedThrew && blockedIds === null && beforeBlocked === afterBlocked,
});
rmSync(lockPath, { force: true });

// ④ withBacklogLock 直接调用 → warn 一条（可观测）
const warns = [];
const origWarn = console.warn;
console.warn = (...a) => warns.push(a.join(' '));
writeFileSync(lockPath, '', 'utf8');
let ran = false;
try {
  withBacklogLock(backlog, () => { ran = true; }, { deadlineMs: 60 });
} catch { /* 允许抛错 */ }
console.warn = origWarn;
steps.push({
  step: '④ withBacklogLock deadline 耗尽 → warn 可观测',
  ran,
  warnCount: warns.length,
  ok: ran && warns.length > 0,
});
rmSync(lockPath, { force: true });

// ⑤ 陈旧锁回收语义不回归
writeFileSync(lockPath, '', 'utf8');
const past = new Date(Date.now() - 10_000);
utimesSync(lockPath, past, past);
let recycled = false;
try {
  recycled = withBacklogLock(backlog, () => true, { deadlineMs: 500 });
} catch { /* ignore */ }
steps.push({
  step: '⑤ 陈旧锁回收（既有语义不回归）',
  recycled,
  ok: recycled === true,
});

rmSync(dir, { recursive: true, force: true });

const pass = steps.every((s) => s.ok);
console.log(JSON.stringify({ pass, steps }, null, 2));
process.exit(pass ? 0 : 1);
