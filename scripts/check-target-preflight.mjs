#!/usr/bin/env node
/**
 * target-preflight 机械闸 · 只读（R141-C1 · 重新进化第二轮阶段① · attribution=human）。
 *
 * 为什么要有它：引擎 v1.7.1 SKILL.md 把 target_preflight（① 靶区归属 ② 路径可达
 * ③ 到期日已到）写成必要否决项，但它只是文字纪律、靠执行者自觉——上一轮 N-C1/C2/C3
 * 白跑 32 分钟正是软闸失效的后果。本脚本把它固化为 CodeLens 侧可复算的机械闸。
 *
 * 用法：node scripts/check-target-preflight.mjs [--manifest=<file>] [--today=YYYY-MM-DD] [--json]
 *   默认清单 = docs/review/target-preflight.json（相对仓库根；清单内路径相对清单所在目录解析）。
 * 退出码：0 = PASS；1 = FAIL（越界 / 不存在 / 未到期 / required 远端不可达）；
 *         2 = UNEXEC（清单缺失或不合契约、today 非法、清单为空）。
 * 只读、无副作用：不写盘、不建目录、不联网（仅 remote.required=true 时发一次 HEAD）。
 */
import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { gateRootOrExit } from './lib/gate-root.mjs';
import { evaluatePreflight, isValidIsoDate, renderReportText, validateManifest } from './lib/target-preflight.mjs';

const ROOT = gateRootOrExit(process.argv, import.meta.url, 1, 'target-preflight');
const DEFAULT_MANIFEST = path.join(ROOT, 'docs', 'review', 'target-preflight.json');
const argManifest = process.argv.find((a) => a.startsWith('--manifest='));
const argToday = process.argv.find((a) => a.startsWith('--today='));
const json = process.argv.includes('--json');

const localDate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const die = (msg) => {
  process.stderr.write(`[UNEXEC] ${msg}\n`);
  process.exit(2);
};

const manifestPath = path.resolve(argManifest ? argManifest.slice('--manifest='.length) : DEFAULT_MANIFEST);
if (!existsSync(manifestPath)) die(`清单不存在：${argManifest ? manifestPath : 'docs/review/target-preflight.json'}`);

let raw;
try {
  raw = JSON.parse(readFileSync(manifestPath, 'utf8'));
} catch (err) {
  die(`清单不是合法 JSON：${String(err.message).slice(0, 120)}`);
}

const v = validateManifest(raw);
if (!v.ok) die(`清单不合契约：${v.errors.join(' ; ')}`);
const manifest = v.manifest;

const todayArg = argToday ? argToday.slice('--today='.length) : manifest.today ?? localDate(new Date());
if (!isValidIsoDate(todayArg)) die(`today 非法（需 YYYY-MM-DD）：${todayArg}`);

/** 存在性 + 可读写探针（只读调用 accessSync，不建目录、不落文件）。 */
function probe(abs) {
  if (!existsSync(abs)) return { exists: false, isDir: false, readable: false, writable: false };
  let isDir = false;
  try {
    isDir = statSync(abs).isDirectory();
  } catch {
    return { exists: true, isDir: false, readable: false, writable: false };
  }
  let readable = true;
  let writable = true;
  try {
    accessSync(abs, constants.R_OK);
  } catch {
    readable = false;
  }
  try {
    accessSync(abs, constants.W_OK);
  } catch {
    writable = false;
  }
  return { exists: true, isDir, readable, writable };
}

/** 可选远端探测：仅当清单显式要求 remote（required=true）才发 HEAD；绝不写。 */
async function probeRemote(remote) {
  if (!remote || !remote.required) return undefined;
  const timeoutMs = Number(remote.timeout_ms) > 0 ? Math.min(Number(remote.timeout_ms), 30000) : 10000;
  try {
    const res = await fetch(remote.url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    if (res.status >= 200 && res.status < 400) {
      return { status: 'PASS', reason: 'remote_ok', summary: `HEAD ${remote.url} → HTTP ${res.status}` };
    }
    return { status: 'FAIL', reason: 'remote_unreachable', summary: `HEAD ${remote.url} → HTTP ${res.status}` };
  } catch (err) {
    const why = err && err.name === 'TimeoutError' ? `超时 ${timeoutMs}ms` : String((err && err.message) || err).slice(0, 80);
    return { status: 'FAIL', reason: 'remote_unreachable', summary: `HEAD ${remote.url} → ${why}` };
  }
}

const remoteResult = await probeRemote(manifest.remote);
const report = evaluatePreflight({ manifest, manifestDir: path.dirname(manifestPath), today: todayArg, probe, remoteResult });

if (json) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  process.stdout.write(`${renderReportText(report)}\n`);
}
process.exit(report.verdict === 'PASS' ? 0 : 1);
