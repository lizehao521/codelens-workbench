// 轮 98 自用验用（增强类 = 基线对照 + 调用方回归 + 闸本体实跑）
//   ① 闸本体正跑 → 必须 exit 0（S1 双向一致 15 == 15）
//   ② 反向：临时删掉 studio 登记行 → 闸必须 exit 1（证明闸能红也能绿，非永真）
//   ③ 还原 → 闸回到 exit 0
// 痕迹落 docs/review/round98-dogfood.txt
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const REG = path.join(ROOT, 'docs/agent/service-write-points.json');
const GATE = path.join(ROOT, 'scripts/check-service-writes.mjs');
const BACKUP = path.join(ROOT, 'codelens-run', 'backups', '_r98_dogfood_registry.bak');

const lines = [];
const runGate = (label) => {
  const r = spawnSync(process.execPath, [GATE], { cwd: ROOT, encoding: 'utf8', timeout: 120_000 });
  lines.push(`[${label}] exit=${r.status}`);
  lines.push((r.stdout ?? '').trim());
  return r.status;
};

let fail = 0;

// ① 正跑
const s1 = runGate('① 正跑（改后）');
if (s1 !== 0) fail += 1;

// ② 反向：删掉 studio 行
const original = readFileSync(REG, 'utf8');
copyFileSync(REG, BACKUP);
const parsed = JSON.parse(original);
const without = parsed.entries.filter((e) => String(e.file) !== 'server/src/services/studio/studio.pipeline.ts');
writeFileSync(REG, JSON.stringify({ ...parsed, entries: without }, null, 2) + '\n', 'utf8');
const s2 = runGate('② 反向探针（删掉 studio 登记行）');
if (s2 !== 1) fail += 1;

// ③ 还原
writeFileSync(REG, original, 'utf8');
const s3 = runGate('③ 还原后');
if (s3 !== 0) fail += 1;

lines.push('');
lines.push(`FAIL=${fail}/3  结论=${fail === 0 ? 'PASS' : 'FAIL'}`);
const text = lines.join('\n');
writeFileSync(path.join(ROOT, 'docs/review/round98-dogfood.txt'), text + '\n', 'utf8');
console.log(text);
process.exit(fail === 0 ? 0 : 1);
