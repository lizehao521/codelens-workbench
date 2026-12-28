#!/usr/bin/env node
/**
 * 外部价值闸 · 只读检查（R10-C1；R12-2/R12-3 扩 V6–V9）。
 * 三问（谁用/用多少/不用会怎样）与 §13.1 三指标必须有可复核的机检载体，不能只写在手册里。
 *   V1 数据面契约 / V2 新增单三问齐备 / V3 判定一致性 / V4 豁免纪律 / V5 项目级读数(不判红)
 *   V6 类型枚举一致（新增 FAIL，存量 WARN）/ V7 对外面一致 / V8 三查指针可解析
 *   V9 指标登记台账（--metrics 通道，判定见 lib/value-metrics.mjs）
 * 退出码 0=全 PASS（SKIP/INFO/WARN 不影响）；1=存在 FAIL。
 * 用法：node scripts/check-value.mjs [--json] [--root=<dir>] [--project] [--metrics]
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { rootFromHere } from './lib/gate-root.mjs';
import { evaluateMetricsLog, checkManualProjectConsistency } from './lib/value-metrics.mjs';
import { recomputeTelemetry } from './lib/value-recompute.mjs';
import {
  loadTypeEnum,
  normalizeTicketId,
  parseLogTickets,
  resolvePointers,
} from './lib/value-facts.mjs';

const argRoot = process.argv.find((a) => a.startsWith('--root='));
const ROOT = argRoot ? path.resolve(argRoot.slice('--root='.length)) : rootFromHere(import.meta.url);
const json = process.argv.includes('--json');
const projectMode = process.argv.includes('--project');
const metricsMode = process.argv.includes('--metrics');
const results = [];
const add = (check, status, msg, detail = '') => results.push({ check, status, msg, detail });

const DATA = 'docs/review/value-check.json';
const LOG = 'RSI-REVIEW-LOG-NEW.md';
const ENUM_FILE = 'docs/review/type-enum.json';
const METRICS_FILE = 'docs/review/metrics-log.jsonl';
const WHO = /^(本人|仅本人|无|外部方[:：].+|外部方名[:：].+)$/;
const COST = ['零', '低', '高'];
const VERDICT = ['立项', '私人自用', '废弃'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const EXT_RE = /^外部方/;
const V7_EXT_OK = new Set(['新功能', '增强']);

/** 读数据面；缺失即 V1 FAIL 并收尾（后续断言无依据）。 */
if (!existsSync(path.join(ROOT, DATA))) {
  add('V1', 'FAIL', `数据面不存在：${DATA}（三问与三指标必须有可查条目，不能只写在手册里）`);
  report();
}
let data;
try {
  data = JSON.parse(readFileSync(path.join(ROOT, DATA), 'utf8'));
} catch (e) {
  add('V1', 'FAIL', `数据面不是合法 JSON：${DATA} — ${e.message}`);
  report();
}

const entries = Array.isArray(data.entries) ? data.entries : [];
const logText = existsSync(path.join(ROOT, LOG)) ? readFileSync(path.join(ROOT, LOG), 'utf8') : '';
const sinceM = /<!--\s*value-check:\s*since=([^\s]+)\s*-->/.exec(logText);
const SINCE = sinceM ? sinceM[1].trim() : String(data.since ?? '');
const TODAY = new Date().toISOString().slice(0, 10);

const { types: TYPES, loaded: enumLoaded } = loadTypeEnum(ROOT, ENUM_FILE);
const allTickets = parseLogTickets(logText);
const at = allTickets.findIndex((t) => t.id === normalizeTicketId(SINCE));
const scoped = at < 0 ? [] : allTickets.slice(at);
const inScopeIds = new Set(scoped.map((t) => t.id));

// ── V1：数据面契约 ───────────────────────────────────────────
const probs = [];
const ids = new Set();
entries.forEach((e, i) => {
  const atTag = e?.id ? `id=${e.id}` : `entries[${i}]`;
  if (!e?.id || typeof e.id !== 'string') probs.push(`${atTag}: 缺 id`);
  else if (ids.has(e.id)) probs.push(`${atTag}: id 重复`);
  else ids.add(e.id);
  if (typeof e.round !== 'number') probs.push(`${atTag}: round 必须是数字`);
  if (!WHO.test(String(e.who_uses ?? ''))) probs.push(`${atTag}: who_uses 必须是「本人/仅本人/无/外部方:<名>」`);
  const calls = e.calls_30d;
  if (!(calls === '无观测' || (typeof calls === 'number' && calls >= 0)))
    probs.push(`${atTag}: calls_30d 必须是数字或「无观测」（无遥测不许编数）`);
  if (!(COST.includes(e.alt_cost) || (e.exempt === true && e.alt_cost === '未评')))
    probs.push(`${atTag}: alt_cost 不在枚举 零/低/高${e.exempt === true ? '（豁免另允许「未评」）' : ''}`);
  if (!(VERDICT.includes(e.verdict) || (e.exempt === true && e.verdict === '未评')))
    probs.push(`${atTag}: verdict 不在枚举 立项/私人自用/废弃${e.exempt === true ? '（豁免另允许「未评」）' : ''}`);
  if (!ISO.test(String(e.recheck_date ?? ''))) probs.push(`${atTag}: recheck_date 必须是 YYYY-MM-DD`);
  if (e.exempt === true && String(e.exempt_reason ?? '').trim().length < 10)
    probs.push(`${atTag}: 豁免必须写 exempt_reason（≥10 字）`);
});
if (!entries.length) probs.push('entries 为空：空表不算落地（反假绿）');
if (probs.length) add('V1', 'FAIL', `${probs.length} 处数据面不合契约`, probs.slice(0, 12).join(' ; '));
else add('V1', 'PASS', `数据面契约齐备（${entries.length} 条；since=${SINCE || '未声明'}）`);

// ── V2：新增单三问齐备（只对 since 之后生效） ─────────────────
if (!existsSync(path.join(ROOT, LOG))) add('V2', 'SKIP', `日志不存在（${LOG}），无法界定新增单`);
else if (!SINCE) add('V2', 'SKIP', '日志未声明 since= 标记，三问闸不启用');
else if (at < 0) add('V2', 'FAIL', `since=${SINCE} 在日志里找不到对应变更单行（声明与实际不符）`);
else if (!scoped.length) add('V2', 'SKIP', `since=${SINCE} 之后尚无变更单 —— 下一轮写单即生效`);
else {
  const byId = new Map(entries.map((e) => [normalizeTicketId(String(e.id)), e]));
  const missing = scoped.filter((t) => !byId.get(t.id) || byId.get(t.id).exempt === true);
  const noThree = scoped.filter((t) => {
    const l = logText.split('\n')[t.line] ?? '';
    return !(/判据\s*[=＝]/.test(l) && /闸门\s*[=＝]/.test(l) && /账本\s*[=＝]/.test(l));
  });
  if (missing.length)
    add('V2', 'FAIL', `${missing.length} 张新增变更单（since=${SINCE} 起共 ${scoped.length} 张）缺 §0.5 三问条目，或试图用豁免绕过`,
      missing.map((t) => `${t.id}(:${t.line + 1})`).join(' '));
  else if (noThree.length)
    add('V2', 'FAIL', `${noThree.length} 张新增变更单缺「判据= / 闸门= / 账本=」三问（F3 未覆盖本节轮号，在此补核）`,
      noThree.map((t) => `${t.id}(:${t.line + 1})`).join(' '));
  else
    add('V2', 'PASS', `since=${SINCE} 起的 ${scoped.length} 张变更单两套三问齐备（§0.5 价值三问 + 判据/闸门/账本）`);
}

// ── V3：判定一致性（反假绿） ─────────────────────────────────
const bad = [];
entries.forEach((e) => {
  if (e.exempt === true) return;
  const zeroCalls = e.calls_30d === 0 || e.calls_30d === '无观测';
  if (e.alt_cost === '零' && zeroCalls && e.verdict === '立项')
    bad.push(`${e.id}: 替代成本=零 且 调用次数=${e.calls_30d} 却判「立项」（不该立项）`);
  if (e.verdict === '私人自用' && EXT_RE.test(String(e.who_uses)))
    bad.push(`${e.id}: 结论=私人自用 但 who_uses=${e.who_uses}（自报矛盾）`);
  if (e.verdict === '立项' && String(e.who_uses) === '无')
    bad.push(`${e.id}: 结论=立项 但 who_uses=无（按「仅本人」写）`);
});
if (bad.length) add('V3', 'FAIL', `${bad.length} 条判定与三问自相矛盾`, bad.slice(0, 12).join(' ; '));
else add('V3', 'PASS', `判定一致性通过（${entries.filter((e) => e.exempt !== true).length} 条在管条目）`);

// ── V4：豁免纪律 ────────────────────────────────────────────
const exempt = entries.filter((e) => e.exempt === true);
const eBad = [];
exempt.forEach((e) => {
  if (inScopeIds.has(normalizeTicketId(String(e.id)))) eBad.push(`${e.id}: 属 since=${SINCE} 之后的新增单，不得豁免`);
  if (ISO.test(String(e.recheck_date ?? '')) && String(e.recheck_date) < TODAY)
    eBad.push(`${e.id}: 豁免到期未复核（recheck_date=${e.recheck_date}，到期即收）`);
});
if (eBad.length) add('V4', 'FAIL', `${eBad.length} 处豁免违规`, eBad.slice(0, 12).join(' ; '));
else add('V4', 'PASS', `豁免纪律通过（${exempt.length} 组存量豁免；到期日 ${exempt.map((e) => e.recheck_date).filter(Boolean).join('/') || '—'}）`);

// ── V6：类型枚举一致（新增 FAIL；存量 WARN + 条数） ───────────
const v6InScope = [], v6Legacy = [];
entries.forEach((e) => {
  const t = String(e.type ?? '');
  if (TYPES.includes(t)) return;
  const rec = `${e.id}: type=${t || '（空）'}`;
  (inScopeIds.has(normalizeTicketId(String(e.id))) ? v6InScope : v6Legacy).push(rec);
});
allTickets.forEach((t) => {
  if (TYPES.includes(t.type)) return;
  const rec = `${t.id}(:${t.line + 1}): type=${t.type || '（空）'}`;
  (inScopeIds.has(t.id) ? v6InScope : v6Legacy).push(rec);
});
if (v6InScope.length) add('V6', 'FAIL', `${v6InScope.length} 处类型不在枚举表（since=${SINCE} 起的新增单）`, v6InScope.slice(0, 12).join(' ; '));
else if (v6Legacy.length)
  add('V6', 'WARN', `枚举表一致（新增单 0 违规）；历史存量 ${v6Legacy.length} 条类型不在清单${enumLoaded ? '' : '（清单未加载，用兜底表）'}，不回溯打红`, v6Legacy.slice(0, 12).join(' ; '));
else add('V6', 'PASS', `类型枚举一致（${TYPES.length} 类：${TYPES.join('/')}）`);

// ── V7：对外面一致 ───────────────────────────────────────────
const v7bad = [];
const topFace = String(data.external_face ?? '').trim();
entries.forEach((e) => {
  if (!EXT_RE.test(String(e.who_uses ?? ''))) return;
  if (!V7_EXT_OK.has(e.type)) v7bad.push(`${e.id}: who_uses=${e.who_uses} 但 type=${e.type}（外部使用方只能挂新功能/增强）`);
  if (topFace === '不做对外') v7bad.push(`${e.id}: 顶层声明「不做对外」但 who_uses=${e.who_uses}（对外面自相矛盾）`);
  const entryFace = e.external_face === undefined ? '' : String(e.external_face).trim();
  if (entryFace && topFace && entryFace !== topFace)
    v7bad.push(`${e.id}: external_face=${entryFace} 与顶层声明 ${topFace} 不一致`);
});
if (v7bad.length) add('V7', 'FAIL', `${v7bad.length} 处对外面与类型/声明矛盾`, v7bad.slice(0, 12).join(' ; '));
else add('V7', 'PASS', topFace === '不做对外' ? '对外面一致（顶层声明「不做对外」，条目无外部方）' : '对外面一致（外部方条目均挂新功能/增强）');

// ── V8：三查指针可解析 ───────────────────────────────────────
const { problems: v8bad, withPointer } = resolvePointers(entries, ROOT);
if (v8bad.length) add('V8', 'FAIL', `${v8bad.length} 处三查指针不可解析`, v8bad.slice(0, 12).join(' ; '));
else add('V8', 'PASS', `三查指针可解析（${withPointer} 条带指针；其余条目未登记指针，留待后续三查补齐）`);

// ── V9：指标登记台账（--metrics 通道） ───────────────────────
if (!metricsMode) add('V9', 'SKIP', '未启用 --metrics 通道；指标台账校验不参与本跑（`npm run check:value -- --metrics`）');
else if (!existsSync(path.join(ROOT, METRICS_FILE)))
  add('V9', 'FAIL', `指标登记台账不存在：${METRICS_FILE}（三指标人工登记必须有可查载体）`);
else {
  const rawLog = readFileSync(path.join(ROOT, METRICS_FILE), 'utf8');
  const { total, errors, telemetry } = evaluateMetricsLog(rawLog);
  if (!total) add('V9', 'FAIL', 'metrics-log.jsonl 为空：0 登记行不得冒充遥测达标（样本为零必须回落「无观测」）');
  else if (errors.length) add('V9', 'FAIL', `${errors.length} 处指标登记不合契约`, errors.slice(0, 12).join(' ; '));
  else {
    // R13-复评：白名单遥测指标**真跑一次复算并比对 value**（不执行 = "可复算"只是纸面）。
    const { checked, errors: recomputeErrors } = recomputeTelemetry(telemetry);
    if (recomputeErrors.length) add('V9', 'FAIL', `${recomputeErrors.length} 条遥测复算对账不符`, recomputeErrors.slice(0, 6).join(' ; '));
    else {
      const telemetryDetail = telemetry.length
        ? checked
            .map((c) => `遥测复算一致 · ${c.metric}: 台账 ${c.expect} = 实跑 ${c.actual}（${c.detail}；宿主 ${telemetry.find((t) => t.id === c.id)?.evidence_cmd}）`)
            .join(' ; ')
        : 'telemetry 未启用';
      add('V9', 'PASS', `指标登记台账齐备（${total} 行；窗口 30±3 天；manual 必带证据命令 + 样本行数；telemetry 白名单 ${telemetry.length} 项，复算 ${checked.length} 条全对账）`, telemetryDetail);
    }
  }
  // R100-C3 · manual 行与项目段 active_use 口径一致（独立项不短路上面的契约/复算分支）
  const cmBad = checkManualProjectConsistency(rawLog, data?.project?.metrics);
  if (cmBad.length) add('V9', 'FAIL', `manual 台账与项目段 active_use 口径矛盾（${cmBad.length} 处）`, cmBad.join(' ; '));
  else if (total && !errors.length) add('V9', 'PASS', 'manual 登记与项目段 active_use 口径一致');
}

// ── V5：项目级读数（§13.1，不判红） ──────────────────────────
const pj = data.project ?? null;
const metricRows = pj?.metrics ? Object.entries(pj.metrics) : [];
const streakMax = metricRows.reduce((m, [, v]) => Math.max(m, Number(v?.streak_fail ?? 0)), 0);
const frozen = pj?.freeze === true || streakMax >= 2;
if (!pj || !metricRows.length) add('V5', 'SKIP', '数据面无 project 段（§13.1 三指标未登记）—— 止损判据此时不生效');
else add('V5', 'INFO',
  `§13.1 三指标：${metricRows.map(([k, v]) => `${k}=${v.value}`).join(' / ')}；最大连续不达标窗口=${streakMax}；${frozen ? '**已触发冻结判据**' : '未触发冻结'}`,
  `窗口 ${pj.window?.start ?? '?'}~${pj.window?.end ?? '?'}；recheck_date=${pj.recheck_date ?? '?'}`);

report();

function report() {
  if (json) {
    process.stdout.write(`${JSON.stringify({ ok: !results.some((r) => r.status === 'FAIL'), results }, null, 2)}\n`);
    process.exit(results.some((r) => r.status === 'FAIL') ? 1 : 0);
  }
  if (projectMode) {
    const p = data?.project;
    console.log('\n=== §13.1 项目级读数（--project）===');
    if (!p?.metrics) console.log('未登记 project 段：三指标暂无数据（不补造数）');
    else {
      console.log(`窗口：${p.window?.start ?? '?'} ~ ${p.window?.end ?? '?'}　recheck_date：${p.recheck_date ?? '?'}`);
      console.log('| 指标 | 判据 | 当前值 | 连续不达标窗口 | 到点动作 |');
      console.log('|---|---|---|---|---|');
      for (const [k, v] of Object.entries(p.metrics))
        console.log(`| ${k} | ${v.target ?? '—'} | ${v.value} | ${v.streak_fail ?? 0} | ${v.action ?? '—'} |`);
      console.log(`\n冻结判据（任一指标连续两个窗口不达标）：${p.freeze === true ? '已触发' : '未触发'}　数据来源：${p.source ?? '—'}`);
    }
    console.log('');
  }
  const pass = results.filter((r) => r.status === 'PASS').length;
  const fail = results.filter((r) => r.status === 'FAIL').length;
  const skip = results.filter((r) => r.status === 'SKIP' || r.status === 'INFO' || r.status === 'WARN').length;
  for (const r of results) {
    const tail = r.detail ? `\n    ${r.detail}` : '';
    console.log(`[${r.status}] ${r.check} ${r.msg}${tail}`);
  }
  console.log(`\n${fail ? 'FAIL' : 'PASS'}：${pass}/${pass + fail} 项通过（SKIP/INFO/WARN ${skip} 项不影响）`);
  process.exit(fail ? 1 : 0);
}
