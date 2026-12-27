/**
 * 能力账本 · 成本档位反证（R58-e10 · v2.88.6 · 红队三轮融合）。
 *
 * 为什么单独抽出来：红队指出「6 行档位改动的反证只写在 evidence 注释里」——注释不是可复算读数。
 * 这里把「同一脚本是否还有别的机器路径」变成一次读盘的引用索引，供 `check-ledger` L8 机检：
 *   · `替代成本=零` 的行不得有活引用（有引用 = 档位误判，先改档再谈裁撤）；
 *   · `替代成本=零` 且状态非「废弃」的裁撤裁决（`retire`）同样要求零活引用，`wire` 必须给出入口。
 *
 * 只读、无副作用；索引口径与 §8.1 规则 5「成本档位不许自证」一致。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const SKIP_DIR = new Set(['node_modules', 'dist', 'dist-client', '.electron-mirror', 'tmp', 'coverage', 'build']);
const EXT = /\.(?:mjs|cjs|ts|tsx|js|json|yml|yaml)$/;
const SCAN = ['scripts', 'server/src', 'server/scripts', 'server/tests', 'client/src', 'desktop', '.github'];
const PKG = ['package.json', 'server/package.json', 'desktop/package.json', 'client/package.json'];

function walk(dir, out) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIR.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (EXT.test(e.name) && !e.name.includes('.bak')) out.push(p);
  }
  return out;
}

/** 建一次引用索引，返回 `base => 引用了它的别的文件个数`。 */
export function buildRefIndex(root) {
  const files = [];
  for (const rel of SCAN) {
    const d = path.join(root, rel);
    if (existsSync(d)) walk(d, files);
  }
  for (const rel of PKG) {
    const f = path.join(root, rel);
    if (existsSync(f)) files.push(f);
  }
  const texts = files.map((f) => ({ f, t: readFileSync(f, 'utf8') }));
  return (base) => (base ? texts.filter((x) => path.basename(x.f) !== base && x.t.includes(base)).length : 0);
}

/** 读零成本裁决台账；不存在/坏 JSON 返回 null（由调用方判 FAIL）。 */
export function readTriage(root) {
  const f = path.join(root, 'docs/agent/ledger-zero-cost-triage.json');
  if (!existsSync(f)) return null;
  try {
    return JSON.parse(readFileSync(f, 'utf8')).entries ?? [];
  } catch {
    return null;
  }
}

const DISPOSE = new Set(['retire', 'wire']);

/**
 * @param rows   账本数据行 `{ line, cells }`（八列，cells[0] 能力 / cells[6] 替代成本 / cells[7] 状态）
 * @param refsOf `buildRefIndex()` 的返回值
 * @param triage `readTriage()` 的返回值
 * @param today  'YYYY-MM-DD'
 */
export function auditCostRefs(rows, refsOf, triage, today) {
  const c = (r, i) => String(r.cells[i] ?? '');
  const baseOf = (r) => {
    const m = c(r, 0).match(/`([^`]+\.(?:mjs|cjs|ts|tsx|js))`/);
    return m ? path.basename(m[1]) : '';
  };
  const problems = [];
  // 少列（表头不全）行由 L1/L7 负责判红，这里只处理结构完整的行，避免 undefined 崩闸。
  const eight = rows.filter((r) => r.cells.length === 8);
  const zeroAlive = eight.filter((r) => c(r, 6).trim() === '零' && !/^废弃/.test(c(r, 7).trim()));
  for (const r of zeroAlive) { // 已「废弃」行不在 zeroAlive 里：退役脚本被文档提及不算活引用
    const n = refsOf(baseOf(r));
    if (n > 0) problems.push(`:${r.line} 零档但有 ${n} 处活引用（${baseOf(r)}）`);
  }
  const horizon = new Date(`${today}T00:00:00Z`);
  horizon.setUTCDate(horizon.getUTCDate() + 33);
  for (const r of zeroAlive) {
    const e = (triage ?? []).find((x) => c(r, 0).includes(x.capability ?? ''));
    if (!e) {
      if (triage === null) problems.push(`:${r.line} 零档非废弃但裁决台账缺失/不可解析`);
      continue;
    }
    if (!DISPOSE.has(e.dispose)) problems.push(`:${e.capability} dispose=${e.dispose} 不在 retire/wire`);
    if (e.dispose === 'retire' && refsOf(path.basename(e.capability)) > 0) {
      problems.push(`${e.capability} 判 retire 但仍有活引用（不许把在用的能力登记成可裁撤）`);
    }
    if (e.dispose === 'wire' && !/入口|entry|npm/.test(String(e.reason ?? ''))) {
      problems.push(`${e.capability} 判 wire 但 reason 未给入口`);
    }
    if (!(String(e.due ?? '') > today && new Date(`${e.due}T00:00:00Z`) <= horizon)) {
      problems.push(`${e.capability} due=${e.due ?? '空'} 不在 (${today}, ${horizon.toISOString().slice(0, 10)}]`);
    }
  }
  return { problems, zeroRows: eight.filter((x) => c(x, 6).trim() === '零').length, zeroAlive: zeroAlive.length };
}
