#!/usr/bin/env node
/**
 * 缺陷 / 证伪台账闸（R8-C2，v2.86.0）· 只读检查。
 *
 * 为什么加这条闸：缺陷与证伪原只活在仓库外评审目录与未跟踪的 `.self-upgrade/*.jsonl` 里（`grep refutation` = 0 命中），
 * 于是 v4 §8「登记即承诺」在缺陷面上是空的：残差写进 CHANGELOG 散文，却没有机器在到期那天翻回来复核。
 *
 * 八项断言：
 *   D1 结构      —— `docs/review/defects.jsonl` 每行合法 JSON，九字段齐（id / clause_id / type /
 *                   location / status / fixed_in / refutation / recheck_date / evidence）
 *   D2 主键      —— id 唯一，格式 `<轮>-C<序>`（落地单）或 `K-<两位>`（跨轮卡点）
 *   D3 枚举      —— status ∈ {open,fixed,deferred,superseded}；type ∈ 缺陷五类；location / evidence 非空
 *   D4 条款登记  —— clause_id 必须 ∈ `docs/review/defects-clauses.json`（条款注册表镜像，带 source 指针）
 *   D5 到期未复核 —— 到期当天算到期：`open` 到期日必须 == today（当天必须处理）；`deferred` 到期日必须
 *                   > today 且 `recheck_date − deferred_since ≤ 30+3`（超一次授权窗口 = 二次延期）。口径见 lib
 *   D6 修必修得实 —— status=fixed 必须给 fixed_in（真实存在的 tag）+ evidence（可定位指针）
 *   D7 证伪口径 —— status ∈ {open,deferred} 必须给 refutation，含窗口枚举（30 自然日/20 交易日/3 轮）+ 量化条件
 *   D8 反假绿    —— 台账 0 条即 FAIL（空台账不算通过）
 *   D10 分摊闸 —— 同日负债（open+deferred）≤8；到期日 ≥3 个且全在 (today, today+30+3]（R14：原 35 条压两天）
 *   D9 条款镜像自洽 —— `defects-clauses.json` 每条带 text_sha256 且重算一致（镜像被手改成"像某条款"的文本即判红；
 *                   仓外真源漂移由 W4 人工对账，本闸不假装能自动）
 *
 * 退出码：0 = D1–D10 全 PASS；1 = 存在 FAIL。
 * 用法：node scripts/check-defects.mjs [--json] [--root=<dir>] [--today=YYYY-MM-DD]
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WINDOW_DAYS, WINDOW_TOLERANCE, checkRowSemantics, checkRepartition, computeLiability } from './lib/defect-liability.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argRoot = process.argv.find((a) => a.startsWith('--root='));
const ROOT = argRoot ? path.resolve(argRoot.slice('--root='.length)) : path.resolve(HERE, '..');
const argToday = process.argv.find((a) => a.startsWith('--today='));
// 取**本地**日期（D2 H15）：`toISOString()` 是 UTC，UTC+8 晨间 00:00–08:00 会拿到"昨天"，误伤 open/deferred 判定。
const localDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TODAY = argToday ? argToday.slice('--today='.length) : localDate(new Date());
const json = process.argv.includes('--json');

const LEDGER = 'docs/review/defects.jsonl';
const CLAUSES = 'docs/review/defects-clauses.json';
const FIELDS = ['id', 'clause_id', 'type', 'location', 'status', 'fixed_in', 'refutation', 'recheck_date', 'evidence'];
const STATUS = ['open', 'fixed', 'deferred', 'superseded'];
const TYPES = ['空转', '裸奔', '未接线', '结构债', '需求'];
const ID_RE = /^(?:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*-C\d+[a-z]?|K-\d{2})$/;
const WINDOW = /(30\s*自然日|20\s*交易日|3\s*轮)/;

const results = [];
const add = (check, status, msg, detail = '') => results.push({ check, status, msg, detail });
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

// ── 读台账 ─────────────────────────────────────────────────
const rows = [];
const parseProblems = [];
if (!existsSync(path.join(ROOT, LEDGER))) {
  add('D1', 'FAIL', `台账不存在：${LEDGER}`);
} else {
  const lines = read(LEDGER).split('\n');
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch (err) {
      parseProblems.push(`:${i + 1} JSON 非法（${err.message.slice(0, 40)}）`);
      return;
    }
    const miss = FIELDS.filter((f) => !(f in obj));
    if (miss.length) parseProblems.push(`:${i + 1} 缺字段 ${miss.join('/')}`);
    // R14：deferred 行必须带 deferred_since（首挂日）——否则「是否二次延期」无从判定。
    else if (obj.status === 'deferred' && !('deferred_since' in obj)) parseProblems.push(`:${i + 1} deferred 行缺 deferred_since`);
    rows.push({ line: i + 1, obj });
  });
  add(
    'D1',
    parseProblems.length ? 'FAIL' : 'PASS',
    parseProblems.length
      ? `${parseProblems.length} 行结构不合规（${rows.length} 条可解析）`
      : `${rows.length} 条 / 九字段齐（deferred 行另带 deferred_since）`,
    parseProblems.slice(0, 10).join(' | '),
  );
}

// ── D2 主键 / D3 枚举 / D4 条款 ────────────────────────────
const seen = new Map();
const dup = [];
const badId = []; // id 不合规
for (const r of rows) {
  const id = String(r.obj.id ?? '');
  if (seen.has(id)) dup.push(`${id}（:${seen.get(id)} 与 :${r.line}）`);
  else seen.set(id, r.line);
  if (!ID_RE.test(id)) badId.push(`:${r.line} → ${id}`);
}
add(
  'D2',
  dup.length || badId.length ? 'FAIL' : 'PASS',
  dup.length || badId.length ? `${dup.length} 处 id 重复 / ${badId.length} 处 id 格式不合规` : `${rows.length} 条 id 唯一且格式合规（<轮>-C<序> 或 K-##）`,
  [...dup.slice(0, 5), ...badId.slice(0, 5)].join(' | '),
);

const badEnum = []; // 枚举/空字段不合规
for (const r of rows) {
  const o = r.obj;
  if (!STATUS.includes(o.status)) badEnum.push(`:${r.line} status=${o.status}（应 ∈ ${STATUS.join('/')}）`);
  if (!TYPES.includes(o.type)) badEnum.push(`:${r.line} type=${o.type}（应 ∈ 缺陷五类）`);
  for (const f of ['location', 'evidence']) if (typeof o[f] !== 'string' || !o[f].trim()) badEnum.push(`:${r.line} ${f} 为空`);
}
add(
  'D3',
  badEnum.length ? 'FAIL' : 'PASS',
  badEnum.length ? `${badEnum.length} 处 status / type / location / evidence 不合规` : `${rows.length} 条 status ∈ 四档、type ∈ 缺陷五类、location 与 evidence 非空`,
  badEnum.slice(0, 10).join(' | '),
);

let clauses = null;
let clausesRaw = [];
if (existsSync(path.join(ROOT, CLAUSES))) {
  try {
    const parsed = JSON.parse(read(CLAUSES));
    clausesRaw = parsed.clauses ?? [];
    clauses = new Set(clausesRaw.map((c) => String(c.clause_id)));
    const miss = rows.filter((r) => !clauses.has(String(r.obj.clause_id)));
    add(
      'D4',
      miss.length ? 'FAIL' : 'PASS',
      miss.length
        ? `${miss.length} 条 clause_id 不在注册表镜像内`
        : `${rows.length} 条 clause_id 全部 ∈ ${CLAUSES}（${clauses.size} 个条款）`,
      miss.slice(0, 10).map((r) => `:${r.line} → ${r.obj.clause_id}`).join(' | '),
    );
  } catch (err) {
    add('D4', 'FAIL', `条款注册表镜像无法解析：${CLAUSES}（${err.message.slice(0, 60)}）`);
  }
} else {
  add('D4', 'FAIL', `缺条款注册表镜像：${CLAUSES}（clause_id 将无从校验，不接受自由文本）`);
}

// ── D9 条款镜像自洽（R9-RA-C6 / W-1）────────────────────────
if (clauses) {
  const badFp = [];
  for (const c of clausesRaw) {
    const want = typeof c.text_sha256 === 'string' ? c.text_sha256 : '';
    if (!want) badFp.push(`${c.clause_id} 缺 text_sha256`);
    else {
      const got = createHash('sha256').update(`${c.clause_id}\n${c.text ?? ''}`).digest('hex');
      if (got !== want) badFp.push(`${c.clause_id} 指纹不符（记 ${want.slice(0, 12)}… 实 ${got.slice(0, 12)}…）`);
    }
  }
  add(
    'D9',
    badFp.length ? 'FAIL' : 'PASS',
    badFp.length
      ? `${badFp.length} 处条款镜像自洽失败`
      : `${clausesRaw.length} 条条款 text_sha256 全部重算一致（镜像自洽；仓外真源不在 CI 可达范围，见 W4 对账）`,
    badFp.slice(0, 10).join(' | '),
  );
}

// ── D5 到期与语义（open=当天必须处理 / deferred=授权延期但计入负债；口径见 lib/defect-liability.mjs）
const badDate = [];
for (const r of rows.filter((x) => ['open', 'deferred'].includes(x.obj.status))) {
  const d = r.obj.recheck_date;
  if (!(typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))) badDate.push(`:${r.line} ${r.obj.id} 无到期日`);
}
const overdue = [];
const semProblems = [];
for (const r of rows) {
  for (const p of checkRowSemantics(r.obj, TODAY)) {
    // 到期未改判与二次延期都算"到期纪律"红；缺首挂日 / open 写未来日算"语义"红。分类靠 code，不靠正则猜。
    if (p.code === 'expired' || p.code === 'defer-span') overdue.push({ id: r.obj.id, msg: p.msg });
    else semProblems.push(p.msg);
  }
}
add(
  'D5',
  overdue.length || badDate.length || semProblems.length ? 'FAIL' : 'PASS',
  overdue.length || badDate.length || semProblems.length
    ? `${overdue.length} 条到期未复核或二次延期 + ${semProblems.length} 条语义不合规 + ${badDate.length} 条缺到期日（today=${TODAY}）`
    : `0 条到期未复核（含二次延期）、0 条语义不合规（today=${TODAY}；open/deferred 共 ${rows.filter((r) => ['open', 'deferred'].includes(r.obj.status)).length} 条，open=当天必须处理，deferred 授权窗口 ≤${WINDOW_DAYS}+${WINDOW_TOLERANCE} 天）`,
  [...overdue.map((o) => o.msg), ...semProblems, ...badDate].slice(0, 8).join(' | '),
);

// ── D6 修必修得实 ──────────────────────────────────────────
let tagList = null;
try {
  tagList = new Set(execFileSync('git', ['tag', '-l'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean));
} catch {
  tagList = null; // 非 git 环境（夹具）：只验格式，不验存在性
}
const POINTER_RE = /([A-Za-z0-9_./-]+\.(?:mjs|cjs|ts|tsx|js|json|md)):(\d+)/g;
const badFixed = []; // 缺 fixed_in / evidence 或指针漂移
const goodPointer = []; // 漂移的指针
let pointerChecked = 0;
for (const r of rows.filter((x) => x.obj.status === 'fixed')) {
  const o = r.obj;
  const tagOk = typeof o.fixed_in === 'string' && /^v\d+\.\d+\.\d+$/.test(o.fixed_in);
  if (!tagOk) badFixed.push(`:${r.line} ${o.id} fixed_in=${o.fixed_in ?? 'null'}（应为 v<semver>）`);
  else if (tagList && !tagList.has(o.fixed_in)) badFixed.push(`:${r.line} ${o.id} fixed_in=${o.fixed_in}（本地无此 tag）`);
  if (typeof o.evidence !== 'string' || o.evidence.trim().length < 8) badFixed.push(`:${r.line} ${o.id} evidence 缺失或过短`);
  // R58-M-C6（v2.88.7）：`path:NNN` 形指针必须可定位（文件在 + 行号 ≤ 行数）；纯文字指针只点数、不判红。
  for (const [, rel, n] of String(`${o.location ?? ''} ${o.evidence ?? ''}`).matchAll(POINTER_RE)) {
    const abs = path.join(ROOT, rel);
    if (!existsSync(abs)) goodPointer.push(`${o.id}→${rel}（文件不存在）`);
    else if (+n > readFileSync(abs, 'utf8').split('\n').length) goodPointer.push(`${o.id}→${rel}:${n}（超出行数）`);
    else pointerChecked++;
  }
}
for (const p of goodPointer) badFixed.push(`指针漂移 ${p}`);
add(
  'D6',
  badFixed.length ? 'FAIL' : 'PASS',
  badFixed.length
    ? `${badFixed.length} 处 fixed 条目不合规（缺 fixed_in / evidence，或指针漂移）${tagList ? '' : '（无 git，仅验格式）'}`
    : `${rows.filter((r) => r.obj.status === 'fixed').length} 条 fixed 全部给 fixed_in（${tagList ? '真 tag' : '格式'}）+ evidence；可定位指针 ${pointerChecked} 个全部命中`,
  badFixed.slice(0, 10).join(' | '),
);

// ── D7 证伪口径 ────────────────────────────────────────────
const badRef = [];
for (const r of rows.filter((x) => ['open', 'deferred'].includes(x.obj.status))) {
  const ref = typeof r.obj.refutation === 'string' ? r.obj.refutation : '';
  if (!ref.trim()) badRef.push(`:${r.line} ${r.obj.id} 无 refutation`);
  else if (!WINDOW.test(ref)) badRef.push(`:${r.line} ${r.obj.id} 缺窗口口径（30 自然日 / 20 交易日 / 3 轮）`);
  else if (!/\d/.test(ref)) badRef.push(`:${r.line} ${r.obj.id} 缺量化条件（无数字）`);
}
add(
  'D7',
  badRef.length ? 'FAIL' : 'PASS',
  badRef.length
    ? `${badRef.length} 条 open/deferred 的 refutation 不合规`
    : `${rows.filter((r) => ['open', 'deferred'].includes(r.obj.status)).length} 条 open/deferred 均给出量化条件 + 窗口口径`,
  badRef.slice(0, 10).join(' | '),
);

// ── D8 反假绿 ──────────────────────────────────────────────
add('D8', rows.length ? 'PASS' : 'FAIL', rows.length ? `台账非空：${rows.length} 条（空台账不算通过）` : '台账 0 条 —— 空台账不算通过（反假绿）');

// ── D10 分摊闸（R14：到期悬崖）── 曾 35 条压两天 = 今天不可能红
const repart = checkRepartition(rows.map((r) => r.obj), TODAY);
const liability = repart.liability;
add(
  'D10',
  repart.ok ? 'PASS' : 'FAIL',
  repart.ok
    ? `分摊合规：负债 ${liability.total} 条落在 ${liability.distinctDates} 个到期日（单日峰值 ${liability.maxPerDate} ≤ ${8}；全部 ∈ (${TODAY}, ${liability.windowEnd}]）`
    : `${repart.problems.length} 处分摊不合规（同日期上限 8 / 至少 3 个日期 / 窗口内）`,
  repart.problems.slice(0, 8).join(' | '),
);

const statusCount = {};
for (const r of rows) statusCount[r.obj.status] = (statusCount[r.obj.status] ?? 0) + 1;

report();

function report() {
  const fails = results.filter((r) => r.status === 'FAIL');
  if (json) {
    console.log(
      JSON.stringify(
        {
          ok: fails.length === 0,
          checks: results,
          total: rows.length,
          statusCount,
          overdue: overdue.map((o) => o.id),
          liability: {
            open: liability.open,
            deferred: liability.deferred,
            total: liability.total,
            dueWithin30: liability.dueWithin30,
            byDate: liability.byDate,
            maxPerDate: liability.maxPerDate,
            distinctDates: liability.distinctDates,
            windowEnd: liability.windowEnd,
          },
          today: TODAY,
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
    console.log(`\n状态分布：${Object.entries(statusCount).map(([k, v]) => `${k}×${v}`).join(' / ') || '（空）'}`);
    // 负债必须显式读数（R14）：光看 "open 0" 等于没看 —— 真负债是 open+deferred。
    console.log(
      `负债 = open+deferred 共 ${liability.total} 条（其中到期 ≤${WINDOW_DAYS} 天 ${liability.dueWithin30} 条；"≤${WINDOW_DAYS} 天"是近 30 天读数口径，分摊窗上限为 ${WINDOW_DAYS}+${WINDOW_TOLERANCE} 天）；` +
        `到期日 ${liability.distinctDates} 个 / 单日峰值 ${liability.maxPerDate} 条：` +
        (liability.byDate.map((b) => `${b.date}(${b.count})`).join(' ') || '（无）'),
    );
    console.log(`\n${fails.length === 0 ? 'PASS' : 'FAIL'}：${results.length - fails.length}/${results.length} 项通过`);
  }
  process.exit(fails.length === 0 ? 0 : 1);
}
