#!/usr/bin/env node
/**
 * 外部价值闸 · 只读检查（R10-C1，v2.86.7 / 手册 v4.1）。
 *
 * 为什么加这条闸：
 *   v4.1 §0.5 立了三问（谁用 / 用多少 / 不用会怎样），§13.1 立了三指标（主动自用频次 / 维护成本 / 外部使用方）。
 *   但"写在手册里"和"被用起来"是两件事——上一轮 44 条缺陷、13 张旧单全部只有"自用中"，
 *   没有任何一条能回答"除了我，还有谁用 / 不用会怎样"。所以三问必须有**机检载体**，否则它只是散文。
 *
 * 五项断言（V5 只在 --project 下输出，不参与 PASS/FAIL）：
 *   V1 数据面契约 —— `docs/review/value-check.json` 存在、可解析、`entries` 非空（反假绿：空表不算落地）；
 *                    每条的枚举、`recheck_date`、`id` 唯一性逐条校验。
 *   V2 新增单三问齐备 —— 日志里 `<!-- value-check: since=<变更单 id> -->` 声明的那张单**及其之后**的变更单，
 *                    必须在 `entries` 里有对应条目；缺 = FAIL。**只对新增生效**，存量靠 exempt 登记，不回溯。
 *                    为何不用数字 floor：日志同时存在两套轮号（治理轮 R30–R53 与 v4 文档面轮 R10），
 *                    数字比较会把 62 张历史单误判成"新增单"（首跑真实踩到，见报告 §生效验证）。
 *   V3 判定一致性（反假绿） —— `替代成本=零` 却判「立项」= FAIL（含"调用次数=0"与"无观测"两种写法）；
 *                    `结论=私人自用` 但`谁用`写了外部方 = FAIL（自报矛盾）；`结论=立项` 必须写明 `谁用`。
 *   V4 豁免纪律 —— 豁免条目必须有 `exempt_reason`（≥10 字）与 `recheck_date`；
 *                    **since 之后的新增单不得豁免**；豁免到期未复核 = FAIL（到期就收，见 §13.1 口径）。
 *   V5 项目级读数（`--project`） —— 输出 §13.1 三指标当前值 + 连续不达标窗口数 + 是否触发冻结。
 *                    本项**不判红**：指标未达标是事实，不是脚本错；闸红只留给"数据假"和"规则被绕过"。
 *
 * 退出码：0 = 全 PASS（V5 不影响退出码）；1 = 存在 FAIL。
 * 用法：node scripts/check-value.mjs [--json] [--root=<dir>] [--project]
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { rootFromHere } from './lib/gate-root.mjs';

const argRoot = process.argv.find((a) => a.startsWith('--root='));
const ROOT = argRoot ? path.resolve(argRoot.slice('--root='.length)) : rootFromHere(import.meta.url);
const json = process.argv.includes('--json');
const projectMode = process.argv.includes('--project');
const results = [];
const add = (check, status, msg, detail = '') => results.push({ check, status, msg, detail });

const DATA = 'docs/review/value-check.json';
const LOG = 'RSI-REVIEW-LOG-NEW.md';
const TYPES = ['新功能', '增强', '接线', '修复', '文档', '治理'];
const WHO = /^(本人|仅本人|无|外部方[:：].+|外部方名[:：].+)$/;
const COST = ['零', '低', '高'];
const VERDICT = ['立项', '私人自用', '废弃'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const roundOf = (s) => Number((/^[-*]\s*\**R(\d+)-C\d+/.exec(s) ?? [])[1] ?? NaN);

/** 读数据面；缺失即 V1 FAIL 并直接收尾（后续断言无依据）。 */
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
/**
 * 适用范围由日志里的 `<!-- value-check: since=<变更单 id> -->` 声明，**不用数字 floor**：
 * 日志里同时存在两套轮号（治理轮 R30–R53 与 v4 文档面轮 R10），数字比较会把历史单误判成新增单。
 * 语义：`since` 那张单**及其之后**出现的变更单行属于"新增"，必须落三问条；之前的按 exempt 登记不回溯。
 */
const logText = existsSync(path.join(ROOT, LOG)) ? readFileSync(path.join(ROOT, LOG), 'utf8') : '';
const sinceM = /<!--\s*value-check:\s*since=([^\s]+)\s*-->/.exec(logText);
const SINCE = sinceM ? sinceM[1].trim() : String(data.since ?? '');
const floor = Number(data.floor ?? 0);
const TODAY = new Date().toISOString().slice(0, 10);

// ── V1：数据面契约 ───────────────────────────────────────────
const probs = [];
const ids = new Set();
entries.forEach((e, i) => {
  const at = e?.id ? `id=${e.id}` : `entries[${i}]`;
  if (!e?.id || typeof e.id !== 'string') probs.push(`${at}: 缺 id`);
  else if (ids.has(e.id)) probs.push(`${at}: id 重复`);
  else ids.add(e.id);
  if (typeof e.round !== 'number') probs.push(`${at}: round 必须是数字（豁免条目也要写清属于哪一轮）`);
  if (!TYPES.includes(e.type)) probs.push(`${at}: type 不在枚举 ${TYPES.join('/')}`);
  if (!WHO.test(String(e.who_uses ?? ''))) probs.push(`${at}: who_uses 必须是「本人/仅本人/无/外部方:<名>」`);
  const calls = e.calls_30d;
  if (!(calls === '无观测' || (typeof calls === 'number' && calls >= 0)))
    probs.push(`${at}: calls_30d 必须是数字或「无观测」（无遥测不许编数）`);
  // 豁免条目允许「未评」：存量不回溯，但不许拿一个编出来的档位冒充评过（诚实标注优先于枚举整齐）
  if (!(COST.includes(e.alt_cost) || (e.exempt === true && e.alt_cost === '未评')))
    probs.push(`${at}: alt_cost 不在枚举 零/低/高${e.exempt === true ? '（豁免条目另允许「未评」）' : ''}`);
  if (!(VERDICT.includes(e.verdict) || (e.exempt === true && e.verdict === '未评')))
    probs.push(`${at}: verdict 不在枚举 立项/私人自用/废弃${e.exempt === true ? '（豁免条目另允许「未评」）' : ''}`);
  if (!ISO.test(String(e.recheck_date ?? ''))) probs.push(`${at}: recheck_date 必须是 YYYY-MM-DD（否则永远不会有结论）`);
  if (e.exempt === true) {
    if (String(e.exempt_reason ?? '').trim().length < 10) probs.push(`${at}: 豁免必须写 exempt_reason（≥10 字）`);
  }
});
if (!entries.length) probs.push('entries 为空：空表不算落地（反假绿）');
if (probs.length) add('V1', 'FAIL', `${probs.length} 处数据面不合契约`, probs.slice(0, 12).join(' ; '));
else add('V1', 'PASS', `数据面契约齐备（${entries.length} 条；since=${SINCE || '未声明'}）`);

// ── V2：新增单三问齐备（只对 since 之后的单生效） ───────────
let inScopeIds = new Set();
if (!existsSync(path.join(ROOT, LOG))) {
  add('V2', 'SKIP', `日志不存在（${LOG}），无法界定新增单`);
} else if (!SINCE) {
  add('V2', 'SKIP', '日志未声明 <!-- value-check: since=<变更单 id> -->，三问闸不启用（无法界定新增单）');
} else {
  const logLines = logText.split('\n');
  const allTickets = logLines
    .map((l, i) => ({ line: i, id: (/^[-*]\s*\**R\d+-C\d+/.exec(l) ?? [''])[0].replace(/^[-*]\s*\**/, '') }))
    .filter((t) => t.id);
  const at = allTickets.findIndex((t) => t.id.toUpperCase() === SINCE.toUpperCase());
  const scoped = at < 0 ? [] : allTickets.slice(at);
  inScopeIds = new Set(scoped.map((t) => t.id.toUpperCase()));
  const byId = new Map(entries.map((e) => [String(e.id).toUpperCase(), e]));
  const missing = scoped.filter((t) => {
    const e = byId.get(t.id.toUpperCase());
    return !e || e.exempt === true;
  });
  // 顺带核「判据= / 闸门= / 账本=」三问：change-forms 的 F3 按治理轮号 floor=55 划范围，
  // v4 文档面轮（R10）在 floor 之下 → F3 显示 SKIP。这是 F3 的覆盖缺口，本闸在此补上（只加严，不改 F1–F4）。
  const noThree = scoped.filter((t) => {
    const l = logLines[t.line] ?? '';
    return !(/判据\s*[=＝]/.test(l) && /闸门\s*[=＝]/.test(l) && /账本\s*[=＝]/.test(l));
  });
  if (at < 0) add('V2', 'FAIL', `since=${SINCE} 在日志里找不到对应变更单行（声明与实际不符）`);
  else if (!scoped.length) add('V2', 'SKIP', `since=${SINCE} 之后尚无变更单 —— 下一轮写单即生效`);
  else if (missing.length)
    add(
      'V2',
      'FAIL',
      `${missing.length} 张新增变更单（since=${SINCE} 起共 ${scoped.length} 张）缺 §0.5 三问条目，或试图用豁免绕过`,
      missing.map((t) => `${t.id}(:${t.line + 1})`).join(' '),
    );
  else if (noThree.length)
    add(
      'V2',
      'FAIL',
      `${noThree.length} 张新增变更单缺「判据= / 闸门= / 账本=」三问（F3 未覆盖本节轮号，在此补核）`,
      noThree.map((t) => `${t.id}(:${t.line + 1})`).join(' '),
    );
  else
    add(
      'V2',
      'PASS',
      `since=${SINCE} 起的 ${scoped.length} 张变更单两套三问齐备（§0.5 价值三问 + 判据/闸门/账本；${scoped.map((t) => t.id).join(' ')}）`,
    );
}

// ── V3：判定一致性（反假绿） ─────────────────────────────────
const bad = [];
entries.forEach((e) => {
  if (e.exempt === true) return;
  const zeroCalls = e.calls_30d === 0 || e.calls_30d === '无观测';
  if (e.alt_cost === '零' && zeroCalls && e.verdict === '立项')
    bad.push(`${e.id}: 替代成本=零 且 调用次数=${e.calls_30d} 却判「立项」（§0.5 新闸：不该立项）`);
  if (e.verdict === '私人自用' && /^外部方/.test(String(e.who_uses)))
    bad.push(`${e.id}: 结论=私人自用 但 who_uses=${e.who_uses}（自报矛盾）`);
  if (e.verdict === '立项' && String(e.who_uses) === '无')
    bad.push(`${e.id}: 结论=立项 但 who_uses=无（连"谁用"都空着，按「仅本人」写）`);
});
if (bad.length) add('V3', 'FAIL', `${bad.length} 条判定与三问自相矛盾`, bad.slice(0, 12).join(' ; '));
else add('V3', 'PASS', `判定一致性通过（${entries.filter((e) => e.exempt !== true).length} 条在管条目）`);

// ── V4：豁免纪律 ────────────────────────────────────────────
const exempt = entries.filter((e) => e.exempt === true);
const eBad = [];
exempt.forEach((e) => {
  if (inScopeIds.has(String(e.id).toUpperCase())) eBad.push(`${e.id}: 属 since=${SINCE} 之后的新增单，不得豁免`);
  if (ISO.test(String(e.recheck_date ?? '')) && String(e.recheck_date) < TODAY)
    eBad.push(`${e.id}: 豁免到期未复核（recheck_date=${e.recheck_date}，到期即收）`);
});
if (eBad.length) add('V4', 'FAIL', `${eBad.length} 处豁免违规`, eBad.slice(0, 12).join(' ; '));
else add('V4', 'PASS', `豁免纪律通过（${exempt.length} 组存量豁免；到期日 ${exempt.map((e) => e.recheck_date).filter(Boolean).join('/') || '—'}）`);

// ── V5：项目级读数（§13.1，不判红） ──────────────────────────
const pj = data.project ?? null;
const metricRows = pj?.metrics ? Object.entries(pj.metrics) : [];
const streakMax = metricRows.reduce((m, [, v]) => Math.max(m, Number(v?.streak_fail ?? 0)), 0);
const frozen = pj?.freeze === true || streakMax >= 2;
if (!pj || !metricRows.length) {
  add('V5', 'SKIP', '数据面无 project 段（§13.1 三指标未登记）—— 止损判据此时不生效');
} else {
  add(
    'V5',
    'INFO',
    `§13.1 三指标：${metricRows.map(([k, v]) => `${k}=${v.value}`).join(' / ')}；最大连续不达标窗口=${streakMax}；${frozen ? '**已触发冻结判据**' : '未触发冻结'}`,
    `窗口 ${pj.window?.start ?? '?'}~${pj.window?.end ?? '?'}；recheck_date=${pj.recheck_date ?? '?'}`,
  );
}

report();

function report() {
  if (json) {
    process.stdout.write(`${JSON.stringify({ ok: !results.some((r) => r.status === 'FAIL'), results }, null, 2)}\n`);
    process.exit(results.some((r) => r.status === 'FAIL') ? 1 : 0);
  }
  if (projectMode) {
    const pj = data?.project;
    console.log('\n=== §13.1 项目级读数（--project）===');
    if (!pj?.metrics) console.log('未登记 project 段：三指标暂无数据（不补造数）');
    else {
      console.log(`窗口：${pj.window?.start ?? '?'} ~ ${pj.window?.end ?? '?'}　recheck_date：${pj.recheck_date ?? '?'}`);
      console.log('| 指标 | 判据 | 当前值 | 连续不达标窗口 | 到点动作 |');
      console.log('|---|---|---|---|---|');
      for (const [k, v] of Object.entries(pj.metrics))
        console.log(`| ${k} | ${v.target ?? '—'} | ${v.value} | ${v.streak_fail ?? 0} | ${v.action ?? '—'} |`);
      console.log(`\n冻结判据（任一指标连续两个窗口不达标）：${pj.freeze === true ? '已触发' : '未触发'}　数据来源：${pj.source ?? '—'}`);
    }
    console.log('');
  }
  const pass = results.filter((r) => r.status === 'PASS').length;
  const fail = results.filter((r) => r.status === 'FAIL').length;
  const skip = results.filter((r) => r.status === 'SKIP' || r.status === 'INFO').length;
  for (const r of results) {
    const tail = r.detail ? `\n    ${r.detail}` : '';
    console.log(`[${r.status}] ${r.check} ${r.msg}${tail}`);
  }
  console.log(`\n${fail ? 'FAIL' : 'PASS'}：${pass}/${pass + fail} 项通过（SKIP/INFO ${skip} 项不影响）`);
  process.exit(fail ? 1 : 0);
}
