#!/usr/bin/env node
/**
 * 能力账本结构闸 · 只读检查（R3-C3，v2.81.0）。
 *
 * 为什么加这条闸：
 *   v4 §8（`docs/agent/CODELENS-EVOLUTION-PLAYBOOK-v4.md` §8）规定账本八列、状态四档、且「账本 ≠ 逐轮流水」。
 *   本闸把「结构与取值」变成可复算读数；「该降级哪个」按 v4 §8「>3 轮无最近使用 → 降级待查」由人裁决（只列不判红）。
 *
 * 断言：
 *   L1 八列表头    —— §1–§4 表头逐字等于 v4 §8 八列；且 EIGHT 常量须与 §8 文档表头一致（红队 F2）
 *   L2 状态四档    —— 状态**基词**（首个「（」「·」前）∈ 四档 ∪ `docs/agent/ledger-status-extensions.json` 登记扩展
 *   L3 最近使用格式 —— 每行「最近使用」须 `YYYY-MM-DD`（可多值）或 `—`；乱码/相对时间即 FAIL
 *   L7 八列取值    —— 两列取值域 + 空即 FAIL（规则 3）；零且 0 次须「废弃」（规则 1）；自用中+无观测须有痕（规则 2）；
 *                      零且非废弃须在 `docs/agent/ledger-zero-cost-triage.json` 登记裁决（规则 5，红队 F3）
 *   L4 两本账分离  —— 不得出现变更单流水行（`| R<n>-C<m> |`）或「轮 <n> 段」小节；流水应在 `docs/review/ledger-rounds.md`
 *
 *   L6 处置台账    —— 「已写未接线 / 仅库内」每行须有 wire/defer/retire 处置（W2）
 *   L8 成本反证    —— 零档行不得有活引用；零档非废弃的裁决须 retire(零引用)/wire(给入口)（红队三轮，见 lib/ledger-cost-refs.mjs）
 * 另输出「降级待查」清单（最近使用早于 `--stale-days`，默认 30 天）——人工动作清单，非 FAIL。
 * 退出码：0 = L1–L4、L6、L7、L8 全 PASS；1 = 存在 FAIL。
 * 用法：node scripts/check-ledger.mjs [--json] [--root=<dir>] [--stale-days=30]
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TICKET_ID_RE } from './lib/value-facts.mjs';
import { auditCostRefs, buildRefIndex, readTriage } from './lib/ledger-cost-refs.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argRoot = process.argv.find((a) => a.startsWith('--root='));
const ROOT = argRoot ? path.resolve(argRoot.slice('--root='.length)) : path.resolve(HERE, '..');
const argStale = process.argv.find((a) => a.startsWith('--stale-days='));
const STALE_DAYS = argStale ? Number(argStale.slice('--stale-days='.length)) : 30;
const json = process.argv.includes('--json');
const results = [];
const add = (check, status, msg, detail = '') => results.push({ check, status, msg, detail });

const LEDGER = 'CAPABILITY-LEDGER.md';
const EXT = 'docs/agent/ledger-status-extensions.json';
const ROUNDS = 'docs/review/ledger-rounds.md';
const EIGHT = ['能力', '入口', '调用方', '自用证据', '最近使用', '30 天调用次数', '替代成本', '状态'];
/** 八列下各列的固定下标（不要再靠「倒数第 N」取列：增两列后倒数会错位） */
const COL = { status: 7, date: 4, calls: 5, cost: 6, evidence: 3 };
const FOUR = ['自用中', '已写未接线', '仅库内', '废弃'];

const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
if (!existsSync(path.join(ROOT, LEDGER))) {
  add('L1', 'FAIL', `账本不存在：${LEDGER}`);
  report();
}

const lines = read(LEDGER).split('\n');
let extensions = [];
if (existsSync(path.join(ROOT, EXT))) {
  try {
    const parsed = JSON.parse(read(EXT));
    extensions = Array.isArray(parsed.extensions) ? parsed.extensions.map((e) => String(e.value)) : [];
    add('L2', 'PASS', `状态扩展登记 ${extensions.length} 项（${EXT}）`, extensions.join(' / '));
  } catch (err) {
    add('L2', 'FAIL', `状态扩展登记文件无法解析：${EXT}（${err.message}）`);
  }
} else {
  add('WARN', 'WARN', `未找到状态扩展登记文件 ${EXT}（四档外取值将一律 FAIL）`);
}

/** 单元格切分：先按 `\|` 占位再 split（正文里的 `|` 必须转义，否则列会错位） */
const splitCells = (line) => line.replace(/\\\|/g, '\u0001').split('|').slice(1, -1).map((c) => c.trim().replace(/\u0001/g, '|'));
const STATUS_OK = new Set([...FOUR, ...extensions]);
const baseOf = (cell) => String(cell).split(/[（(·]/)[0].trim();

/** 找 §1–§4 的八列表头与数据行（只认这四个章节下的表；§0 是两列人格登记表，不算能力表） */
const tables = [];
let section = '';
for (let i = 0; i < lines.length; i += 1) {
  const h = /^##\s+(\d+)\./.exec(lines[i]);
  if (h) section = h[1];
  if (!['1', '2', '3', '4'].includes(section)) continue;
  if (!/^\|\s*能力\s*\|/.test(lines[i])) continue;
  const head = splitCells(lines[i]);
  const rows = [];
  for (let j = i + 2; j < lines.length; j += 1) {
    if (!/^\|/.test(lines[j])) break;
    const cells = splitCells(lines[j]);
    rows.push({ line: j + 1, cells });
  }
  tables.push({ headLine: i + 1, head, rows, section });
}

// ── L1：八列表头（含「文档 §8 表头 ↔ EIGHT 常量」名实一致，红队 F2 融合）──
// 只拿常量比账本 = 自证；必须再比一次文档，才能抓住「文档改了、代码没跟」。
const DOC_HEAD = (() => {
  const f = path.join(ROOT, 'docs/agent/CODELENS-EVOLUTION-PLAYBOOK-v4.md');
  if (!existsSync(f)) return null;
  const line = readFileSync(f, 'utf8').split('\n').find((l) => /^\|\s*能力\s*\|/.test(l));
  return line ? splitCells(line).map((c) => c.replace(/\*\*/g, '').trim()) : null;
})();
if (tables.length < 4) {
  add('L1', 'FAIL', `只找到 ${tables.length} 张能力表（应为 §1–§4 共 4 张，表头以「| 能力 |」起头）`);
} else {
  const bad = tables.filter((t) => t.head.join('|') !== EIGHT.join('|'));
  const docDrift = DOC_HEAD && DOC_HEAD.join('|') !== EIGHT.join('|') ? DOC_HEAD : null;
  add(
    'L1',
    bad.length || docDrift ? 'FAIL' : 'PASS',
    docDrift
      ? `EIGHT 常量与 v4 §8 文档表头不同步（文档 = ${DOC_HEAD.join(' / ')}）`
      : bad.length
      ? `${bad.length}/${tables.length} 张表的表头不是 v4 §8 八列`
      : `${tables.length} 张能力表表头 == v4 §8 八列（${EIGHT.join(' / ')}；且 == 文档 §8 表头）`,
    [...bad.map((t) => `${LEDGER}:${t.headLine} → ${t.head.join(' | ')}`), ...(docDrift ? ['docs/agent/CODELENS-EVOLUTION-PLAYBOOK-v4.md §8 表头 ≠ EIGHT'] : [])].join(' ；'),
  );
}

// ── L2：状态四档（基词） ─────────────────────────────────────
const allRows = tables.flatMap((t) => t.rows);
// 列数由 L1 判；取值走固定下标（增列后靠「倒数第 N」会取错列 → L2/L3 假绿）
const cellAt = (r, i) => (r.cells.length > i ? r.cells[i] : '');
const statusCell = (r) => cellAt(r, COL.status);
const dateCell = (r) => cellAt(r, COL.date);
const badStatus = allRows.filter((r) => r.cells.length >= 1 && !STATUS_OK.has(baseOf(statusCell(r))));
const statusCount = {};
for (const r of allRows) {
  if (r.cells.length < 1) continue;
  const b = baseOf(statusCell(r));
  statusCount[b] = (statusCount[b] ?? 0) + 1;
}
add(
  'L2',
  badStatus.length ? 'FAIL' : 'PASS',
  badStatus.length
    ? `${badStatus.length} 行状态基词不在四档 ∪ 扩展登记内`
    : `${allRows.length} 行状态基词全部合规（${Object.entries(statusCount).map(([k, v]) => `${k}×${v}`).join(' / ')}）`,
  badStatus.slice(0, 20).map((r) => `${LEDGER}:${r.line} → ${statusCell(r)}`).join(' | '),
);

// ── L3：最近使用格式 ────────────────────────────────────────
const badDate = allRows.filter((r) => {
  const cell = dateCell(r);
  if (cell === '—' || cell === '-' || cell === '') return false;
  const dates = cell.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
  return dates.length === 0;
});
add(
  'L3',
  badDate.length ? 'FAIL' : 'PASS',
  badDate.length
    ? `${badDate.length} 行「最近使用」既不是 YYYY-MM-DD 也不是 —`
    : `${allRows.length} 行「最近使用」格式合规（YYYY-MM-DD 或 —）`,
  badDate.slice(0, 20).map((r) => `${LEDGER}:${r.line} → ${dateCell(r)}`).join(' | '),
);

// ── L4：两本账分离 ─────────────────────────────────────────
// L4 行判据：变更单 id 口径与 check-change-forms / check-value 同源（R13 · D2-H5：
// 此处曾自写 `R\d+-C\d+`，漏掉 `R12-1` 写法；现取首列去 `|` 与 `*` 后用唯一正则整值判定）。
const ledgerRowId = (l) => {
  const cell = l.replace(/^\|/, '').split('|')[0].replace(/\*/g, '').trim();
  return TICKET_ID_RE.test(cell) ? cell : '';
};
const flowRows = lines
  .map((l, i) => ({ l, i: i + 1 }))
  .filter(({ l }) => ledgerRowId(l) !== '');
const flowSections = lines
  .map((l, i) => ({ l, i: i + 1 }))
  .filter(({ l }) => /^#{2,4}\s*轮\s*\d+\s*段/.test(l));
const roundsOk = existsSync(path.join(ROOT, ROUNDS)) && /轮\s*\d+\s*段/.test(read(ROUNDS));
add(
  'L4',
  flowRows.length || flowSections.length ? 'FAIL' : 'PASS',
  flowRows.length || flowSections.length
    ? `账本内仍有逐轮流水：${flowRows.length} 条变更单行 + ${flowSections.length} 个「轮 N 段」小节（应移入 ${ROUNDS}）`
    : `账本无逐轮流水（0 条变更单行 / 0 个轮段小节），流水在 ${ROUNDS}：${roundsOk ? '存在且非空' : '缺失或为空'}`,
  [...flowRows.slice(0, 10).map((x) => `:${x.i}`), ...flowSections.slice(0, 10).map((x) => `:${x.i}`)].join(' '),
);
if (!roundsOk) add('L4', 'FAIL', `流水外移文件缺失或为空：${ROUNDS}`);

// ── L7：八列取值（§8.1 两列 + 写死规则）──
// 规则 3：两列任一为空 = 状态不予采信 → FAIL；规则 1：零 + 0 次 → 必须「废弃」；规则 2：自用中 + 无观测 → 须有真实痕迹
const CALLS_RE = /^(?:\d+ 次|无观测)$/;
const COST_OK = new Set(['零', '低', '高']);
const badCalls = allRows.filter((r) => !CALLS_RE.test(String(cellAt(r, COL.calls)).trim()));
const badCost = allRows.filter((r) => !COST_OK.has(String(cellAt(r, COL.cost)).trim()));
const emptyCols = allRows.filter((r) => !String(cellAt(r, COL.calls)).trim() || !String(cellAt(r, COL.cost)).trim());
const zeroCostStillAlive = allRows.filter(
  (r) => String(cellAt(r, COL.cost)).trim() === '零' && String(cellAt(r, COL.calls)).trim() === '0 次' && baseOf(statusCell(r)) !== '废弃',
);
const selfUseNoTrace = allRows.filter(
  (r) => baseOf(statusCell(r)) === '自用中' && String(cellAt(r, COL.calls)).trim() === '无观测' && String(cellAt(r, COL.evidence)).trim() === '',
);
// 规则 2 的灰度：证据只写「静态可达 / 判据齐全」而不带真实调用痕迹 → 不判红（历史行状态变更属裁撤决策），
// 但必须在读数里点名，作为「自用中」降级待查清单，防止静默把静态可达当自用。
const weakEvidence = allRows.filter(
  (r) => baseOf(statusCell(r)) === '自用中' && /静态可达|判据齐全/.test(String(cellAt(r, COL.evidence))),
);
// 规则 5（红队 F3）：零成本非废弃 = 该裁撤或该接线，不许靠「无观测」绕过规则 1 养老；须在 triage 登记裁决（登记不改状态）。
const TRIAGE = readTriage(ROOT);
const zeroAlive = allRows.filter((r) => cellAt(r, COL.cost) === '零' && baseOf(statusCell(r)) !== '废弃');
const untriaged = zeroAlive.filter((r) => !TRIAGE?.some((e) => r.cells[0].includes(e.capability) && e.dispose && e.reason && e.due));
const l7Problems = [
  ...badCalls.slice(0, 8).map((r) => `:${r.line} 30 天调用次数=${cellAt(r, COL.calls) || '空'}`),
  ...badCost.slice(0, 8).map((r) => `:${r.line} 替代成本=${cellAt(r, COL.cost) || '空'}`),
  ...zeroCostStillAlive.slice(0, 8).map((r) => `:${r.line} 零成本+0 次但状态=${baseOf(statusCell(r))}`),
  ...selfUseNoTrace.slice(0, 8).map((r) => `:${r.line} 自用中+无观测但自用证据空`),
  ...untriaged.slice(0, 8).map((r) => `:${r.line} 零成本且非废弃但未登记裁撤/接线裁决`),
];
add(
  'L7',
  l7Problems.length ? 'FAIL' : 'PASS',
  l7Problems.length
    ? `${l7Problems.length} 处八列取值不合规（${allRows.length} 行）`
    : `${allRows.length} 行八列取值合规（调用次数 ${allRows.filter((r) => /无观测/.test(cellAt(r, COL.calls))).length} 无观测 / ${allRows.filter((r) => /\d+ 次/.test(cellAt(r, COL.calls))).length} 有读数；替代成本 高 ${allRows.filter((r) => cellAt(r, COL.cost) === '高').length} / 低 ${allRows.filter((r) => cellAt(r, COL.cost) === '低').length} / 零 ${allRows.filter((r) => cellAt(r, COL.cost) === '零').length}；「自用中」证据只写静态可达/判据齐全 ${weakEvidence.length} 行 → 降级待查，不判红；零成本非废弃 ${zeroAlive.length} 行已登记裁决 ${zeroAlive.length - untriaged.length}/${zeroAlive.length}）`,
  l7Problems.join(' | '),
);


// ── L8：成本档位反证（红队三轮 · 注释型反证不算反证）──────────
const today0 = new Date().toISOString().slice(0, 10);
const costAudit = auditCostRefs(allRows, buildRefIndex(ROOT), TRIAGE, today0);
const costMsg = costAudit.problems.length
  ? `${costAudit.problems.length} 处成本档位与活引用/裁决不一致`
  : `成本档位反证通过（零档 ${costAudit.zeroRows} 行无活引用；零档非废弃 ${costAudit.zeroAlive} 行裁决合规）`;
add('L8', costAudit.problems.length ? 'FAIL' : 'PASS', costMsg, costAudit.problems.slice(0, 8).join(' | '));

// ── L6：未接线/仅库内行的处置台账（W2 · R9 ④-K1/④-K2）─────────
// 账本 §4 附里每一行「已写未接线 / 仅库内」都必须有一条处置（wire / defer / retire）。
// 反假绿：双向一致（账本有的台账必须有；台账有的要么仍在账本、要么已 wire/retire 带证据），
// 证据非空，defer 必须带到期日 —— 否则"处置"两字就是又一次口头承诺。
const WIRING = 'docs/agent/wiring-decisions.json';
try {
  const dec = JSON.parse(read(WIRING));
  const entries = dec.entries ?? [];
  const byFile = new Map(entries.map((e) => [String(e.file), e]));
  const openRows = allRows.filter((r) => /已写未接线|仅库内/.test(String(cellAt(r, COL.status))));
  const miss = openRows.filter((r) => !byFile.has(String(r.cells[0] ?? '').replace(/`/g, '').trim()));
  const badEntry = entries.filter((e) => {
    if (!['wire', 'defer', 'retire'].includes(e.disposition)) return true;
    if (typeof e.evidence !== 'string' || e.evidence.trim().length < 8) return true;
    if (e.disposition === 'defer' && !/^\d{4}-\d{2}-\d{2}$/.test(String(e.expiry ?? ''))) return true;
    return false;
  });
  const stillOpen = new Set(openRows.map((r) => String(r.cells[0] ?? '').replace(/`/g, '').trim()));
  const gone = entries.filter((e) => !stillOpen.has(e.file) && !['wire', 'retire'].includes(e.disposition));
  const problems = [
    ...miss.slice(0, 8).map((r) => `:${r.line} ${String(r.cells[0]).trim()} 无处置`),
    ...badEntry.slice(0, 8).map((e) => `${e.file} 处置字段不合规（${e.disposition}/${e.expiry ?? '无到期'}）`),
    ...gone.slice(0, 8).map((e) => `${e.file} 已不在账本却仍判 defer`),
  ];
  add(
    'L6',
    problems.length ? 'FAIL' : 'PASS',
    problems.length
      ? `${problems.length} 处处置台账不合规（账本未接线/仅库内 ${openRows.length} 行 / 台账 ${entries.length} 条）`
      : `账本未接线/仅库内 ${openRows.length} 行全部有处置；台账 ${entries.length} 条（wire ${entries.filter((e) => e.disposition === 'wire').length} / defer ${entries.filter((e) => e.disposition === 'defer').length} / retire ${entries.filter((e) => e.disposition === 'retire').length}），defer 均带到期日`,
    problems.join(' | '),
  );
} catch (err) {
  add('L6', 'FAIL', `处置台账不可得或无法解析：${WIRING}（${err.message.slice(0, 60)}）`);
}

// ── 降级待查清单（v4 §8 · 人工动作，不判红） ──
const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`); // 不许写死日期（写死即随时间失真）
const stale = [];
for (const r of allRows) {
  const dates = (dateCell(r).match(/\d{4}-\d{2}-\d{2}/g) ?? []).sort();
  const latest = dates[dates.length - 1];
  const days = latest ? Math.round((today - new Date(`${latest}T00:00:00Z`)) / 86_400_000) : null;
  if (!latest || days > STALE_DAYS) stale.push({ line: r.line, name: (r.cells[0] ?? '').slice(0, 40), latest: latest ?? '—', days });
}

report();
function report() {
  const fails = results.filter((r) => r.status === 'FAIL');
  if (json) {
    console.log(
      JSON.stringify(
        {
          ok: fails.length === 0,
          checks: results,
          tables: tables.length,
          rows: allRows.length,
          statusCount,
          stale: { thresholdDays: STALE_DAYS, items: stale },
        },
        null,
        2,
      ),
    );
  } else {
    for (const r of results) {
      console.log(`[${r.status}] ${r.check} ${r.msg}`);
      if (r.detail && r.status !== 'PASS') console.log(`        ${r.detail}`);
    }
    console.log(`\n降级待查清单（v4 §8「>${STALE_DAYS} 天无最近使用」· 人工裁决，不判红）：${stale.length} 条`);
    for (const s of stale.slice(0, 40)) console.log(`  :${s.line} ${s.name} —— 最近使用 ${s.latest}${s.days === null ? '' : `（${s.days} 天）`}`);
    console.log(`\n${fails.length === 0 ? 'PASS' : 'FAIL'}：${results.length - fails.length}/${results.length} 项通过`);
  }
  process.exit(fails.length === 0 ? 0 : 1);
}
