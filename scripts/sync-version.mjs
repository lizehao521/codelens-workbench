#!/usr/bin/env node
/**
 * 版本生成链（C′ 阶段②）：`version.json` 是唯一**手写**真值，四包 `package.json` 与四份
 * `package-lock.json` 的版本字段是**生成物**——本脚本把它们写回 SSOT 值。
 *
 * 为什么不是"再断言一遍相等"（阶段①已经能断言相等）：
 *   断言相等只能证明"当下碰巧一致"，下一版仍要靠人手工改 12 处；生成链才把"副本"变成
 *   "引用"：手只改 `version.json`，其余由本脚本落地，并由 CI 断言「写入后 `git diff` 为空」。
 *
 * 生成物清单由 SSOT 自己声明（`version.json.generated`），判据脚本读同一份清单，
 * **不在两处各写一份列表**（否则又制造新的副本）。
 *
 * 安全锚：写入前先验证每个文件的「JSON 往返字节相同」（npm 实际就这么写盘）。往返不一致
 * 就拒绝处理该文件——避免结构化作序改写把整份 lock 重排成"巨大 diff"，那会掩盖真正的版本变更。
 *
 * 用法：
 *   node scripts/sync-version.mjs               # 写入（有变化才落盘）
 *   node scripts/sync-version.mjs --check       # 只读：有漂移即 exit 1
 *   node scripts/sync-version.mjs --root=<dir>  # 对另一棵树操作（判据用临时目录）
 *   node scripts/sync-version.mjs --json        # 机读
 * 退出码：0 = 已同步 / 无漂移；1 = 有漂移（--check）或结构异常。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argRoot = process.argv.find((a) => a.startsWith('--root='));
const ROOT = argRoot ? path.resolve(argRoot.slice('--root='.length)) : path.resolve(HERE, '..');
const CHECK = process.argv.includes('--check');
const JSON_OUT = process.argv.includes('--json');

const SSOT = path.join(ROOT, 'version.json');
if (!existsSync(SSOT)) {
  process.stdout.write(`[FAIL] version.json 不存在：${SSOT}\n`);
  process.exit(1);
}
const ssot = JSON.parse(readFileSync(SSOT, 'utf8'));
const V = String(ssot.version ?? '');
if (!/^\d+\.\d+\.\d+(?:[-+][\w.]+)?$/.test(V)) {
  process.stdout.write(`[FAIL] SSOT version 不是合法 semver：${JSON.stringify(V)}\n`);
  process.exit(1);
}

/** 生成物清单：SSOT 声明。lock 的两个点（顶层 version / packages[""].version）都在同一文件里。 */
const generated = Array.isArray(ssot.generated) ? ssot.generated.map(String) : [];
if (generated.length === 0) {
  process.stdout.write('[FAIL] version.json 未声明 generated（生成物清单缺失）\n');
  process.exit(1);
}

const rows = [];
let failed = false;

for (const rel of generated) {
  const abs = path.join(ROOT, rel);
  if (!existsSync(abs)) {
    rows.push({ file: rel, status: 'MISSING' });
    failed = true;
    continue;
  }
  const before = readFileSync(abs, 'utf8');
  // 换行归一：Windows 检出（core.autocrlf）是 CRLF，往返锚按 LF 比较、写回仍保留原 EOL（兼容 lone CR）。
  const eol = before.includes('\r\n') ? '\r\n' : '\n';
  const beforeLf = before.replace(/\r\n?/g, '\n');
  const data = JSON.parse(beforeLf);
  // 往返字节锚：npm 的写盘格式必须能被 2 空格 + 结尾换行精确复现，否则拒绝改写
  const roundTrip = `${JSON.stringify(data, null, 2)}\n`;
  if (roundTrip !== beforeLf) {
    rows.push({ file: rel, status: 'REFUSE_ROUNDTRIP' });
    failed = true;
    continue;
  }
  const points = [];
  if (typeof data.version === 'string') {
    points.push('version');
    data.version = V;
  }
  const rootEntry = data.packages?.[''];
  if (rootEntry && typeof rootEntry.version === 'string') {
    points.push('packages[""].version');
    rootEntry.version = V;
  }
  if (points.length === 0) {
    rows.push({ file: rel, status: 'NO_POINT' });
    failed = true;
    continue;
  }
  const after = `${JSON.stringify(data, null, 2)}\n`;
  if (after === beforeLf) {
    rows.push({ file: rel, status: 'IN_SYNC', points });
    continue;
  }
  if (CHECK) {
    rows.push({ file: rel, status: 'DRIFT', points });
    failed = true;
    continue;
  }
  writeFileSync(abs, eol === '\n' ? after : after.replace(/\n/g, '\r\n'), 'utf8');
  rows.push({ file: rel, status: 'WRITTEN', points });
}

if (JSON_OUT) {
  process.stdout.write(`${JSON.stringify({ ssot: V, mode: CHECK ? 'check' : 'write', rows, ok: !failed }, null, 2)}\n`);
} else {
  for (const r of rows) {
    const extra = r.points ? `（${r.points.join(' + ')}）` : '';
    process.stdout.write(`[${r.status}] ${r.file}${extra}\n`);
  }
  const okCount = rows.filter((r) => r.status === 'IN_SYNC').length;
  process.stdout.write(
    failed
      ? `\n版本生成链：${CHECK ? '存在漂移' : '存在异常'}（生成物 ${rows.length} 个，已同步 ${okCount} 个）\n`
      : `\n版本生成链：OK（SSOT ${V}；生成物 ${rows.length} 个全部等于 SSOT）\n`,
  );
}
process.exit(failed ? 1 : 0);
