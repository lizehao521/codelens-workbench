#!/usr/bin/env node
/**
 * 文档读数 / CHANGELOG 对账闸（W4 · R9 ③-N5 / ③-N4 / ⑥-K1–K4）· 只读检查。
 *
 * 为什么加这条闸：
 *   R9 诊断发现"散文读数"没人管：`README.md:7` 当年写"三档审批"而代码 `ToolApprovalMode` 是四档
 *   （`server/src/types/tool.ts:7` 'none'|'soft'|'hard'|'two_step'）；CHANGELOG 有段无 tag 也没人核。
 *   散文数字与代码分叉时，读文档的人会照着错的口径做判断 —— 这类漂移必须机检。
 *
 * 三项断言：
 *   F1 审批档数  —— 文档里的「N 档审批」必须 == `ToolApprovalMode` 枚举成员数，且括号里枚举值逐字一致
 *                  （中文 README 与英文 README 各一条）
 *   F2 环境键数  —— 文档若写「N 个环境变量 / N env keys」，N 必须 == `envSchema` 键数（读 assert-env-docs 的实测行）
 *   F3 CHANGELOG —— 每个 `## [x.y.z]` 段必须有同名 git tag；无 tag 段必须在 `docs/agent/changelog-untagged.json`
 *                  登记（带原因 + 到期），未登记即 FAIL
 *
 * 退出码：0 = 全 PASS；1 = 存在 FAIL。
 * 用法：node scripts/check-doc-figures.mjs [--json]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { rootFromHere } from './lib/gate-root.mjs';

const ROOT = rootFromHere(import.meta.url);
const json = process.argv.includes('--json');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
// C 阶段（N-C4 延伸）：F4 豁免到期判定的「今天」，支持 --today=YYYY-MM-DD 复算
const argToday = process.argv.find((a) => a.startsWith('--today='));
const localDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TODAY = argToday ? argToday.slice('--today='.length) : localDate(new Date());

const results = [];
const add = (check, status, msg, detail = '') => results.push({ check, status, msg, detail });

// ── F1 审批档数 ─────────────────────────────────────────────
const APPROVAL_ENUM = /export type ToolApprovalMode = ([^;]+);/.exec(read('server/src/types/tool.ts'));
if (!APPROVAL_ENUM) {
  add('F1', 'FAIL', '找不到 ToolApprovalMode 类型定义（server/src/types/tool.ts）');
} else {
  const modes = (APPROVAL_ENUM[1].match(/'[a-z_]+'/g) ?? []).map((s) => s.replace(/'/g, ''));
  const cn = /([一二三四五六七八九十\d]+)\s*档审批（([^）]*)）/.exec(read('README.md'));
  const en = /(Two|Three|Four|Five)-tier approval\*\*:\s*([^,]+),/i.exec(read('README.en.md'));
  const CN_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
  const problems = [];
  if (!cn) problems.push('README.md 未出现「N 档审批（枚举））」句式');
  else {
    const n = Number(cn[1]) || CN_NUM[cn[1]];
    const vals = cn[2].split('/').map((s) => s.trim());
    if (n !== modes.length) problems.push(`README.md 写 ${cn[1]} 档（${n}），代码 ${modes.length} 档`);
    if (vals.join('/') !== modes.join('/')) problems.push(`README.md 枚举 ${vals.join('/')} ≠ 代码 ${modes.join('/')}`);
  }
  if (!en) problems.push('README.en.md 未出现「N-tier approval**」句式');
  else {
    const EN_NUM = { two: 2, three: 3, four: 4, five: 5 };
    const n = EN_NUM[en[1].toLowerCase()];
    const vals = en[2].split('/').map((s) => s.trim().replace(/`/g, '')).join('/');
    if (n !== modes.length) problems.push(`README.en.md 写 ${en[1]}（${n}），代码 ${modes.length} 档`);
    if (vals !== modes.join('/')) problems.push(`README.en.md 枚举 ${vals} ≠ 代码 ${modes.join('/')}`);
  }
  add(
    'F1',
    problems.length ? 'FAIL' : 'PASS',
    problems.length
      ? `${problems.length} 处审批档数不一致`
      : `审批档 = ${modes.length}（${modes.join('/')}），中英文 README 逐字一致`,
    problems.join(' | '),
  );
}

// ── F2 环境键数 ─────────────────────────────────────────────
let envCount = null;
try {
  const out = execFileSync('node', ['scripts/assert-env-docs.mjs'], { cwd: ROOT, encoding: 'utf8' });
  const m = /env schema 键数=(\d+)/.exec(out);
  envCount = m ? Number(m[1]) : null;
} catch (err) {
  add('F2', 'FAIL', `env-docs 读数不可得：${String(err.message).slice(0, 60)}`);
}
if (envCount !== null) {
  const claims = [];
  for (const f of ['README.md', 'README.en.md']) {
    const body = read(f);
    for (const m of body.matchAll(/(\d+)\s*(?:个)?环境变量|\b(\d+)\s+env(?:ironment)? keys?\b/g)) {
      claims.push({ f, n: Number(m[1] ?? m[2]) });
    }
  }
  const bad = claims.filter((c) => c.n !== envCount);
  add(
    'F2',
    bad.length ? 'FAIL' : 'PASS',
    bad.length
      ? `${bad.length} 处散文键数与 schema 不符（schema=${envCount}）`
      : claims.length
        ? `${claims.length} 处散文键数全部 = schema ${envCount}`
        : `文档未写散文键数（0 处），schema=${envCount} —— 无分叉面`,
    bad.map((c) => `${c.f} 写 ${c.n}`).join(' | '),
  );
}

// ── F3 CHANGELOG 段 ↔ tag ──────────────────────────────────
try {
  const body = read('CHANGELOG.md');
  const sections = [...body.matchAll(/^## \[(\d+\.\d+\.\d+)\]/gm)].map((m) => m[1]);
  const tags = new Set(
    execFileSync('git', ['tag', '-l', 'v*'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .map((t) => t.trim().replace(/^v/, ''))
      .filter(Boolean),
  );
  const exempt = existsSync(join(ROOT, 'docs/agent/changelog-untagged.json'))
    ? new Set((JSON.parse(read('docs/agent/changelog-untagged.json')).untagged ?? []).map((x) => String(x.version)))
    : new Set();
  const untagged = sections.filter((v) => !tags.has(v));
  const unregistered = untagged.filter((v) => !exempt.has(v));
  const staleExempt = [...exempt].filter((v) => tags.has(v));
  const problems = [
    ...unregistered.map((v) => `${v} 有段无 tag 且未登记`),
    ...staleExempt.map((v) => `${v} 已打 tag 但仍留在豁免清单`),
  ];
  add(
    'F3',
    problems.length ? 'FAIL' : 'PASS',
    problems.length
      ? `${problems.length} 处 CHANGELOG↔tag 不合规`
      : `段 ${sections.length} / tag ${tags.size}：无 tag 段 ${untagged.length} 个全部已登记（${untagged.join(' / ') || '无'}）`,
    problems.slice(0, 8).join(' | '),
  );
} catch (err) {
  add('F3', 'FAIL', `CHANGELOG↔tag 对账失败：${String(err.message).slice(0, 80)}`);
}

// ── F4：豁免到期（changelog-untagged.json 的 expiry 必须可判）────
// C 阶段（N-C4 延伸）：F3 只查「登记没登记」，expiry 字段无人读写等于永久豁免。
// 口径：expiry 必填且为合法 YYYY-MM-DD；expiry ≤ TODAY（到期当天即失效）→ FAIL；
// 全部未到期 → PASS 并记录最近到期日。日期比较用字符串（同 ISO 可比，不涉时区）。
{
  const problems = [];
  let entries = null;
  try {
    entries = JSON.parse(read('docs/agent/changelog-untagged.json')).untagged ?? [];
  } catch (err) {
    problems.push(`changelog-untagged.json 读取失败：${String(err.message).slice(0, 60)}`);
  }
  const validDate = (s) => {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const t = Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
  };
  const pending = [];
  for (const e of entries ?? []) {
    const v = String(e?.version ?? '');
    if (!validDate(e?.expiry)) {
      problems.push(`${v} 缺合法 expiry（${e?.expiry ?? '空'}）`);
    } else if (e.expiry <= TODAY) {
      problems.push(`${v} 过期（expiry=${e.expiry} ≤ today=${TODAY}）`);
    } else {
      pending.push({ v, expiry: e.expiry });
    }
  }
  if (problems.length) {
    add('F4', 'FAIL', `${problems.length} 处豁免到期/缺失不合规（today=${TODAY}）`, problems.slice(0, 8).join(' | '));
  } else if (!entries || !entries.length) {
    add('F4', 'PASS', `无豁免登记（0 条；today=${TODAY}）`);
  } else {
    const nearest = pending.map((p) => p.expiry).sort()[0];
    add('F4', 'PASS', `豁免 ${entries.length} 条全部未到期（today=${TODAY}，最近到期日 ${nearest}）`);
  }
}

report();

function report() {
  const fails = results.filter((r) => r.status === 'FAIL');
  if (json) {
    console.log(JSON.stringify({ ok: fails.length === 0, checks: results }, null, 2));
  } else {
    for (const r of results) {
      console.log(`[${r.status}] ${r.check} ${r.msg}`);
      if (r.detail && r.status !== 'PASS') console.log(`        ${r.detail}`);
    }
    console.log(`\n${fails.length === 0 ? 'PASS' : 'FAIL'}：${results.length - fails.length}/${results.length} 项通过`);
  }
  process.exit(fails.length === 0 ? 0 : 1);
}
