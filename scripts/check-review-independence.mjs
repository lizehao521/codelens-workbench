#!/usr/bin/env node
/**
 * 评审独立性闸（R8-C1，v2.86.0）· 只读检查。
 *
 * 为什么加这条闸：
 *   本轮实测三条事实：① `package.json` 的 check 类入口八项里没有一项管独立性；
 *   ② `grep -rn refutation docs/review/*.md CAPABILITY-LEDGER.md` = 0 命中；
 *   ③ `docs/review/` 下没有 D2 载体目录 —— 红队 / 蓝军的两个读数只活在仓库外的评审目录里。
 *   于是「本轮走了 D2」变成一句事后谁都能说的话：没有载体、没有判据、没有到期。
 *
 * 派生口径（**不接收自我声明**）：
 *   触及权限面 = 该轮 diff 命中写范围 / 写意图 / 审批 / 契约类路径，
 *   或 `server/src/tools/**` 的新增行里出现 `category: 'file'`。
 *   轮次 = 本地 `v<semver>` tag，逐轮 diff = 上一 tag..本 tag（最早一轮对父提交）。
 *   判据文件（`tests/`、`*.test.ts(x)`）不计入权限面——它改不动执行路径；否则"补一条判据"也会被迫走 D2。
 *   这条口径可以从 git 复算，因此「我这轮没碰权限面」不能靠嘴说。
 *
 * 五项断言：
 *   R1 轮次发现   —— 至少 1 个 v* tag，且逐轮 diff 可算（0 轮即 FAIL：扫不到不等于通过）
 *   R2 权限面派生 —— 列出权限面轮与命中文件（读数，不判红；判红在 R4）
 *   R3 独立性声明 —— CHANGELOG 每个版本段必须有一行 `独立性：D2` 或 `独立性：D0s（理由≥10 字）`
 *   R4 强度匹配   —— 触及权限面（或标记「结构性」）的轮，声明必须是 D2（D0s 一律 FAIL）
 *   R5 D2 记录    —— `docs/review/d2/<tag>.md` 必须存在，且四件齐：
 *                    ① 红队身份（独立实例 + 非生产者）② 红队结论与分数 ③ 蓝军结论与分数
 *                    ④ 裁决与逐击处置（修 / 不改 + 理由）；并列出本轮全部权限面文件
 *   R6 反假绿     —— 声明 D2 的轮数必须等于成功解析到四件套的记录数（不许"声明了却没记录"）
 *
 * 分数口径：`分数：83` 这类数字，或 `未评分（理由≥10 字）`——后者在输出里单列 WARN，
 *   因为「没有读数」是事实，不该被包装成读数（也不该由实现者事后补一个）。
 *
 * 退出码：0 = R1–R6 全 PASS；1 = 存在 FAIL。
 * 用法：node scripts/check-review-independence.mjs [--json] [--root=<dir>] [--today=YYYY-MM-DD]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argRoot = process.argv.find((a) => a.startsWith('--root='));
const ROOT = argRoot ? path.resolve(argRoot.slice('--root='.length)) : path.resolve(HERE, '..');
const argToday = process.argv.find((a) => a.startsWith('--today='));
const TODAY = argToday ? argToday.slice('--today='.length) : new Date().toISOString().slice(0, 10);
const json = process.argv.includes('--json');

const CHANGELOG = 'CHANGELOG.md';
const D2_DIR = 'docs/review/d2';
const results = [];
const add = (check, status, msg, detail = '') => results.push({ check, status, msg, detail });
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
// R99-C1：读入处统一归一换行（CRLF / 孤立 CR → LF）。
// 闸的切段正则用 `$` 收尾，`$` 在 CRLF 行尾前**不吃 `\r`** —— 于是 "## 红队身份\r"
// 匹配不到 /^#{2,3}\s*(?:\d+[.、]\s*)?(.+)$/，整段被当成不存在，五个字段全判缺：
// 「内容四件齐」被「读入没归一换行」吃成「字段全缺」= 判据自身假红。
// 修在读入口一次，而不是给每条正则各加 `\r?`（后者会把补丁撒到每一处）。
const normalizeEol = (text) => text.replace(/\r\n?/g, '\n');
const readNormalized = (rel) => normalizeEol(read(rel));
const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

/** 权限面路径模式：写范围 / 写意图 / 审批 / 契约 / 工具注册面。 */
const SURFACE = [
  [/(^|\/)write-scope[^/]*\.(m|c)?[jt]s$/, '写范围锁'],
  [/(^|\/)write-intent[^/]*\.(m|c)?[jt]s$/, '写意图登记'],
  [/(^|\/)tool-forge[^/]*\.(m|c)?[jt]s$/, '工具锻造写点'],
  [/(^|\/)executor\.service\.(m|c)?[jt]s$/, '执行器准入'],
  [/(^|\/)approval[^/]*\.(m|c)?[jt]s$/, '审批面'],
  [/(^|\/)permission[^/]*\.(m|c)?[jt]s$/, '权限面'],
  [/(^|\/)scope[^/]*\.(m|c)?[jt]s$/, '范围面'],
  [/(^|\/)[^/]*\.contract\.(m|c)?[jt]s$/, '契约面'],
  [/(^|\/)tool-registry[^/]*\.(m|c)?[jt]s$/, '工具注册面'],
];
// 「标为结构性」只认显式标记：`结构性：是` / `structural: true`。
// 不拿「段落里出现 D2 字样」当结构性 —— 否则一段提到 D2 的正常段会被误升级成必须 D2（第一版就这么错过）。
const STRUCTURAL = /^\s*[-*]?\s*(?:结构性\s*[:：]\s*(?:是|yes|true)|structural\s*[:：]\s*true)/im;
// 判据文件（`tests/`、`*.test.ts(x)`）不计入权限面：它改不动执行路径，只是把边界钉住。
// 反过来说"改判据 = 软化边界"这类假绿不归本闸管（归缺陷台账 + 红队按需复核），本闸不over-claim。
const isTestPath = (f) => /(^|\/)tests?\//.test(f) || /\.test\.[cm]?[jt]sx?$/.test(f);

// ── R1：轮次发现 ────────────────────────────────────────────
let tags = [];
try {
  tags = git(['tag', '-l', 'v*'])
    .split('\n')
    .filter(Boolean)
    .map((t) => ({ t, k: t.slice(1).split('.').map((n) => Number(n) || 0) }))
    .sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2])
    .map((x) => x.t);
} catch (err) {
  add('R1', 'FAIL', `git tag 读取失败（不是 git 仓库？）：${String(err.message).split('\n')[0]}`);
}
const roundDiffs = new Map();
for (let i = 0; i < tags.length; i += 1) {
  const base = i === 0 ? `${tags[i]}^` : tags[i - 1];
  try {
    roundDiffs.set(tags[i], git(['diff', '--name-only', `${base}..${tags[i]}`]).split('\n').filter(Boolean));
  } catch (err) {
    add('R1', 'FAIL', `轮次 diff 算不出：${tags[i]}（base=${base}）：${String(err.message).split('\n')[0]}`);
  }
}
if (tags.length === 0) add('R1', 'FAIL', '扫到 0 个 v* tag —— 扫不到不等于通过（反假绿）');
else add('R1', 'PASS', `轮次发现：${tags.length} 轮（${tags[0]}…${tags[tags.length - 1]}），逐轮 diff 派生自本地 tag`);

// ── R2：权限面派生 ──────────────────────────────────────────
const surfaceOf = (round) => {
  const files = roundDiffs.get(round) ?? [];
  const hits = new Map();
  for (const f of files) {
    if (isTestPath(f)) continue;
    for (const [re, label] of SURFACE) if (re.test(f)) hits.set(f, label);
  }
  for (const f of files.filter((x) => /^server\/src\/tools\/.*\.ts$/.test(x) && !isTestPath(x))) {
    try {
      const body = git(['diff', `${round === tags[0] ? `${round}^` : tags[tags.indexOf(round) - 1]}..${round}`, '--', f]);
      if (/^\+.*category: 'file'/m.test(body)) hits.set(f, '工具声明为 file 类');
    } catch {
      /* diff 失败按未命中处理，R1 已单独报 */
    }
  }
  return [...hits.entries()].map(([file, label]) => ({ file, label }));
};
const surfaces = new Map(tags.map((t) => [t, surfaceOf(t)]));
const surfaceRounds = tags.filter((t) => (surfaces.get(t) ?? []).length > 0);
add(
  'R2',
  'PASS',
  `权限面派生：${surfaceRounds.length} 个权限面轮${surfaceRounds.length ? `（${surfaceRounds.join(' / ')}）` : ''}`,
  surfaceRounds.map((t) => `${t}: ${(surfaces.get(t) ?? []).map((s) => s.file).join(', ')}`).join(' ；'),
);

// ── CHANGELOG 段切分 ────────────────────────────────────────
const changelog = existsSync(path.join(ROOT, CHANGELOG)) ? readNormalized(CHANGELOG).split('\n') : [];
if (!changelog.length) add('R3', 'FAIL', `缺 ${CHANGELOG}（独立性声明无处可写）`);
const sectionOf = (version) => {
  const start = changelog.findIndex((l) => new RegExp(`^##\\s*\\[${version.replace(/\./g, '\\.')}\\]`).test(l));
  if (start < 0) return null;
  const rest = changelog.slice(start + 1);
  const end = rest.findIndex((l) => /^##\s/.test(l));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
};

const headings = (doc) => {
  const out = new Map();
  const lines = doc.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^#{2,3}\s*(?:\d+[.、]\s*)?(.+)$/.exec(lines[i]);
    if (!m) continue;
    const body = [];
    for (let j = i + 1; j < lines.length && !/^#{2,3}\s/.test(lines[j]); j += 1) body.push(lines[j]);
    out.set(m[1].trim(), body.join('\n'));
  }
  return out;
};
/** 分数：数字，或「未评分（理由≥10 字）」。返回 { kind, value } 或 null。 */
const scoreOf = (body) => {
  const num = /分数\s*[:：]\s*(\d+(?:\.\d+)?)/.exec(body ?? '');
  if (num) return { kind: 'num', value: Number(num[1]) };
  const none = /未评分\s*[（(]\s*([^）)]{10,})\s*[）)]/.exec(body ?? '');
  if (none) return { kind: 'none', value: none[1].trim() };
  return null;
};

// ── R3：独立性声明 ─────────────────────────────────────────
const details = [];
const missingDecl = [];
for (const round of tags) {
  const version = round.slice(1);
  const body = sectionOf(version);
  // 只认「独立成行的声明」：正文里解释规则时写到的 `独立性：D0s（理由≥10 字）` 不算声明（第一版就把它当成了声明）。
  const declLine = body
    ? body
        .split('\n')
        .filter((l) => /^\s*[-*]?\s*独立性\s*[:：]/.test(l))
        .pop()
    : undefined;
  const delc = declLine
    ? /独立性\s*[:：]\s*(D2|D0s)\s*(?:[（(]\s*([^）)]*)\s*[）)])?/.exec(declLine)
    : null;
  const decl = delc ? { kind: delc[1], reason: (delc[2] ?? '').trim() } : null;
  const structural = Boolean(body && STRUCTURAL.test(body));
  details.push({ round, surfaces: surfaces.get(round) ?? [], declaration: decl ? `${decl.kind}${decl.reason ? `（${decl.reason}）` : ''}` : null, structural });
  if (!body) missingDecl.push(`${round}（CHANGELOG 无该版本段）`);
  else if (!decl) missingDecl.push(`${round}（段内缺「独立性：」声明）`);
  else if (decl.kind === 'D0s' && decl.reason.length < 10) missingDecl.push(`${round}（D0s 理由 <10 字）`);
}
add(
  'R3',
  missingDecl.length ? 'FAIL' : 'PASS',
  missingDecl.length ? `${missingDecl.length} 轮缺「独立性：」声明或理由不足` : `${tags.length} 轮全部有独立性声明（含 D0s 理由）`,
  missingDecl.slice(0, 10).join(' | '),
);

// ── R4：强度匹配 ───────────────────────────────────────────
const badStrength = details.filter(
  (d) => (d.surfaces.length > 0 || d.structural) && d.declaration && !/^D2/.test(d.declaration),
);
const badStrength2 = details.filter((d) => (d.surfaces.length > 0 || d.structural) && !d.declaration);
add(
  'R4',
  badStrength.length || badStrength2.length ? 'FAIL' : 'PASS',
  badStrength.length || badStrength2.length
    ? `${badStrength.length + badStrength2.length} 个触及权限面 / 标结构性的轮未按 D2 审查`
    : `触及权限面的 ${details.filter((d) => d.surfaces.length > 0).length} 轮全部声明 D2`,
  [...badStrength, ...badStrength2].map((d) => `${d.round} → ${d.declaration ?? '无声明'}`).join(' | '),
);

// ── R5：D2 记录四件套 ──────────────────────────────────────
const d2Rounds = details.filter((d) => d.declaration && /^D2/.test(d.declaration));
const d2Records = [];
const d2Problems = [];
const unscored = [];
for (const d of d2Rounds) {
  const rel = `${D2_DIR}/${d.round}.md`;
  if (!existsSync(path.join(ROOT, rel))) {
    d2Problems.push(`${d.round}：缺 ${rel}`);
    continue;
  }
  const doc = readNormalized(rel);
  const sec = headings(doc);
  const find = (re) => [...sec.entries()].find(([h]) => re.test(h))?.[1] ?? '';
  const redId = find(/红队身份/);
  const redConcl = find(/红队结论/);
  const blueConcl = find(/蓝军结论/);
  const verdict = find(/裁决/);
  const list = find(/权限面清单/);
  const problems = [];
  if (!/独立实例/.test(redId) || !/非生产者/.test(redId)) problems.push('红队身份缺「独立实例」「非生产者」');
  const redScore = scoreOf(redConcl);
  const blueScore = scoreOf(blueConcl);
  if (!redScore) problems.push('红队结论缺分数（数字或「未评分（理由）」）');
  if (!blueScore) problems.push('蓝军结论缺分数（数字或「未评分（理由）」）');
  if (!/[修改]|不改/.test(verdict)) problems.push('裁决段缺逐击处置（修 / 不改）');
  if (!/理由/.test(verdict)) problems.push('裁决段缺理由');
  for (const s of d.surfaces) {
    if (!list.includes(path.basename(s.file))) problems.push(`权限面清单漏列 ${s.file}`);
  }
  if (problems.length) d2Problems.push(`${d.round}：${problems.join('；')}`);
  else d2Records.push(d.round);
  for (const [who, sc] of [['红队', redScore], ['蓝军', blueScore]]) if (sc?.kind === 'none') unscored.push(`${d.round}/${who}`);
}
add(
  'R5',
  d2Problems.length ? 'FAIL' : 'PASS',
  d2Problems.length
    ? `${d2Problems.length} 张 D2 记录不合规`
    : `${d2Records.length} 张 D2 记录四件齐（红队身份 / 红队分数 / 蓝军分数 / 逐击处置 + 权限面清单）`,
  d2Problems.slice(0, 10).join(' | '),
);

// ── R6：反假绿（声明数 == 解析数） ─────────────────────────
add(
  'R6',
  d2Rounds.length === d2Records.length ? 'PASS' : 'FAIL',
  d2Rounds.length === 0
    ? '0 轮声明 D2（本轮无权限面轮）——反假绿项空跑'
    : `声明 D2 的 ${d2Rounds.length} 轮 ↔ 解析到四件套的 ${d2Records.length} 张记录`,
);
if (unscored.length) {
  add('WARN', 'WARN', `${unscored.length} 个读数标为「未评分（附理由）」——如实记录，不补造分数`, unscored.join(' / '));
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
          rounds: tags.length,
          surfaceRounds: surfaceRounds.length,
          d2Records,
          today: TODAY,
          roundDetails: details,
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
    console.log(`\n逐轮读数：${details.map((d) => `${d.round}${d.surfaces.length ? `[权限面×${d.surfaces.length}]` : ''}=${d.declaration ?? '无声明'}`).join(' · ')}`);
    console.log(`\n${fails.length === 0 ? 'PASS' : 'FAIL'}：${results.length - fails.length}/${results.length} 项通过`);
  }
  process.exit(fails.length === 0 ? 0 : 1);
}
