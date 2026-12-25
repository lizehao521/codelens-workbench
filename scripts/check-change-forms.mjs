#!/usr/bin/env node
/**
 * 变更单表单闸 · 只读检查（R5-C1/C2/C3，v2.82.0）。
 *
 * 为什么加这条闸：
 *   v4 的五道硬闸里，A1（自用回路写不出不立项）、A2（判据先行红→绿）、A5（缺闸补三问）
 *   在仓库里**只有文字约束、没有任何机器兜底**（阶段 0 W3 实证：`raw/W3-闸门实证.md` §②）。
 *   同时 v4 §3 的「需求池（搁置）」段落从未以同名形式落地（只有「登记（不立项）」），
 *   缺「为什么搁置 / 缺哪段回路」两字段 —— 于是"不立项"变成一句无法复核的话。
 *
 * 四项断言（F4 需要 git base，只在有"本次改动集"的场合跑）：
 *   F1 需求池 —— 日志存在「## 需求池（搁置）」段，表头含 需求 / 为什么搁置 / 缺哪段回路 / 登记轮次 / 状态 五列，
 *                且至少 1 条数据行（反假绿：空表不算落地）
 *   F2 对账表 —— 日志里表头等于 v4 §13 七列（含「自用状态」）的对账表，每行必须 7 列；且至少存在 1 张（反假绿）
 *   F3 三问   —— 变更单行（`- R<轮>-C<序>：…`）必须含 `判据=` / `闸门=` / `账本=` 三问；
 *                适用范围由日志内 `<!-- change-forms: floor=<轮号> -->` 声明（历史轮次不回改，见该注释）
 *   F4 判据先行 —— 给定 `--base=<ref>`：本次改动里新增/修改的 `server/src/**`、`client/src/**` 非测试文件，
 *                必须同批出现 `*.test.ts(x)` 新增/修改，或在 `docs/agent/judgment-exemptions.json` 登记豁免（含 reason 与 review_by）
 *
 * 退出码：0 = 全 PASS（F4 无 base 时打印 SKIP 不影响退出码）；1 = 存在 FAIL。
 * 用法：node scripts/check-change-forms.mjs [--json] [--root=<dir>] [--base=origin/main]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argRoot = process.argv.find((a) => a.startsWith('--root='));
const ROOT = argRoot ? path.resolve(argRoot.slice('--root='.length)) : path.resolve(HERE, '..');
const argBase = process.argv.find((a) => a.startsWith('--base='));
const BASE = argBase ? argBase.slice('--base='.length) : '';
const json = process.argv.includes('--json');
const results = [];
const add = (check, status, msg, detail = '') => results.push({ check, status, msg, detail });

const LOG = 'RSI-REVIEW-LOG-NEW.md';
const EXEMPT = 'docs/agent/judgment-exemptions.json';
const POOL_COLS = ['需求', '为什么搁置', '缺哪段回路', '登记轮次', '状态'];
const RECON_COLS = ['编号', '所属轮次', '类型', '来源', '处理', '自用状态', '验收状态'];
/** 表头归一：v4 §13 七列在实际书写时会带括号说明（「类型（修复·精炼…）」），比较时剥掉括号备注 */
const baseCol = (c) => String(c).replace(/[（(][^）)]*[）)]/g, '').trim();

const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
if (!existsSync(path.join(ROOT, LOG))) {
  add('F1', 'FAIL', `日志不存在：${LOG}`);
  report();
}
const lines = read(LOG).split('\n');

const tableAfter = (headingRe) => {
  const at = lines.findIndex((l) => headingRe.test(l));
  if (at < 0) return null;
  for (let i = at + 1; i < lines.length; i += 1) {
    if (/^##\s/.test(lines[i])) return null; // 段内没表
    if (/^\|/.test(lines[i])) {
      const head = lines[i].split('|').slice(1, -1).map((c) => c.trim());
      const rows = [];
      for (let j = i + 2; j < lines.length; j += 1) {
        if (!/^\|/.test(lines[j])) break;
        rows.push({ line: j + 1, cells: lines[j].split('|').slice(1, -1).map((c) => c.trim()) });
      }
      return { headLine: i + 1, head, rows };
    }
  }
  return null;
};

// ── F1：需求池（搁置） ─────────────────────────────────────
const pool = tableAfter(/^##\s*需求池（搁置）/);
if (!pool) {
  add('F1', 'FAIL', '日志缺「## 需求池（搁置）」段（v4 §3：写不出自用回路的需求必须登记为什么搁置 / 缺哪段回路）');
} else {
  const miss = POOL_COLS.filter((c) => !pool.head.includes(c));
  add('F1', miss.length ? 'FAIL' : 'PASS', miss.length ? `需求池表头缺列：${miss.join(', ')}` : `需求池表头五列齐（${POOL_COLS.join(' / ')}）`, `:${pool.headLine}`);
  add(
    'F1',
    pool.rows.length ? 'PASS' : 'FAIL',
    pool.rows.length ? `需求池 ${pool.rows.length} 条（非空表）` : '需求池表为空（空表 = 没落地，不算通过）',
  );
  const badRows = pool.rows.filter((r) => r.cells.length !== POOL_COLS.length);
  if (badRows.length) add('F1', 'FAIL', `${badRows.length} 条需求池行不是 ${POOL_COLS.length} 列`, badRows.map((r) => `:${r.line}`).join(' '));
}

// ── F2：对账表 7 列 ───────────────────────────────────────
const recon = [];
for (let i = 0; i < lines.length; i += 1) {
  if (!/^\|\s*编号\s*\|/.test(lines[i])) continue;
  const head = lines[i].split('|').slice(1, -1).map((c) => c.trim());
  if (head.map(baseCol).join('|') !== RECON_COLS.join('|')) continue;
  const rows = [];
  for (let j = i + 2; j < lines.length; j += 1) {
    if (!/^\|/.test(lines[j])) break;
    rows.push({ line: j + 1, cells: lines[j].split('|').slice(1, -1).map((c) => c.trim()) });
  }
  recon.push({ headLine: i + 1, head, rows });
}
add('F2', recon.length ? 'PASS' : 'FAIL', recon.length ? `七列对账表 ${recon.length} 张（含「自用状态」）` : '日志里没有 v4 §13 七列对账表（含「自用状态」列）');
const emptyRecon = recon.filter((t) => t.rows.length === 0);
if (emptyRecon.length) add('F2', 'FAIL', `${emptyRecon.length} 张七列对账表只有表头没有数据行（空表不算落地）`, emptyRecon.map((t) => `:${t.headLine}`).join(' '));
const badRecon = recon.flatMap((t) => t.rows.filter((r) => r.cells.length !== RECON_COLS.length).map((r) => ({ r, t })));
if (badRecon.length) {
  add('F2', 'FAIL', `${badRecon.length} 行对账表不是 7 列`, badRecon.slice(0, 10).map((x) => `:${x.r.line}`).join(' '));
}

// ── F3：变更单三问（按 floor 声明适用范围） ─────────────────
const floorM = /<!--\s*change-forms:\s*floor=(\d+)\s*-->/.exec(lines.join('\n'));
if (!floorM) {
  add('F3', 'SKIP', '日志未声明 <!-- change-forms: floor=N -->，三问闸不启用（无法界定适用轮次）');
} else {
  const floor = Number(floorM[1]);
  const tickets = lines
    .map((l, i) => ({ l, i: i + 1 }))
    // 兼容三种真实写法：`- R55-C1：…`、`- **R50-C2 改**：…`、`* **R53-C1（新功能）**：…`。
    // 表格行（`| R1-C1 | …`）不是变更单条目（那是七列对账表），F2 管列数、F3 不管它。
    .filter(({ l }) => /^[-*]\s*\**R(\d+)-C\d+/.test(l))
    .map(({ l, i }) => ({ l, i, round: Number(/^[-*]\s*\**R(\d+)-C\d+/.exec(l)[1]) }))
    .filter((t) => t.round >= floor);
  const missing = tickets.filter((t) => !(/判据\s*[=＝]/.test(t.l) && /闸门\s*[=＝]/.test(t.l) && /账本\s*[=＝]/.test(t.l)));
  if (!tickets.length) {
    // 反假绿：扫到 0 张就说 0 张，**不冒充 PASS**（否则闸没生效也显示通过，是历史事故同款）
    add('F3', 'SKIP', `floor=${floor} 之后尚无变更单（0 张），三问闸未生效 —— 下一轮写单即生效`);
  } else {
    add(
      'F3',
      missing.length ? 'FAIL' : 'PASS',
      missing.length
        ? `${missing.length} 张变更单（轮 ≥${floor}）缺「判据= / 闸门= / 账本=」三问`
        : `轮 ≥${floor} 的 ${tickets.length} 张变更单三问齐备（A5：缺闸补三问）`,
      missing.slice(0, 10).map((t) => `:${t.i}`).join(' '),
    );
  }
}

// ── F4：判据先行（配对检查，需 base） ───────────────────────
const isTest = (p) => /(^|\/)tests?\//.test(p) || /\.test\.[cm]?[jt]sx?$/.test(p) || /__tests__\//.test(p);
const isSrc = (p) => /^(server|client)\/src\//.test(p);
const pkgOf = (p) => (/^(server|client)\//.exec(p) ?? [])[1] ?? '';
if (!BASE) {
  add('F4', 'SKIP', '未给 --base，跳过判据先行配对（该断言只在有「本次改动集」的 PR 上成立）');
} else {
  let changed = [];
  try {
    changed = execFileSync('git', ['diff', '--name-only', `${BASE}...HEAD`], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean);
  } catch (err) {
    add('F4', 'FAIL', `git diff ${BASE}...HEAD 失败：${err.message.split('\n')[0]}`);
  }
  const srcChanged = changed.filter((p) => isSrc(p) && !isTest(p));
  const testChanged = changed.filter(isTest);
  let exempt = [];
  if (existsSync(path.join(ROOT, EXEMPT))) {
    try {
      const parsed = JSON.parse(read(EXEMPT));
      exempt = Array.isArray(parsed.exemptions) ? parsed.exemptions : [];
      const bad = exempt.filter(
        (e) => !e.path || !e.reason || String(e.reason).trim().length < 8 || !/^\d{4}-\d{2}-\d{2}$/.test(String(e.review_by ?? '')),
      );
      if (bad.length) {
        add('F4', 'FAIL', `${bad.length} 条豁免不合规：需要 path + reason（≥8 字）+ review_by（YYYY-MM-DD）`, bad.map((e) => String(e.path)).join(' | '));
      }
    } catch (err) {
      add('F4', 'FAIL', `豁免登记文件无法解析：${EXEMPT}（${err.message}）`);
    }
  }
  const exemptPaths = new Set(exempt.map((e) => String(e.path)));
  // 配对按包判定：改了 server/src 就必须有 server 侧测试，不能用 client/tests 的空壳顶包
  const uncovered = srcChanged.filter((p) => {
    if (exemptPaths.has(p)) return false;
    const pkg = pkgOf(p);
    return !testChanged.some((t) => pkgOf(t) === pkg);
  });
  if (uncovered.length) {
    add(
      'F4',
      'FAIL',
      `判据先行（A2）：${uncovered.length} 个 src 改动在本包内没有同批测试变更，也未登记豁免`,
      uncovered.slice(0, 10).join(' | '),
    );
  } else if (srcChanged.length) {
    add(
      'F4',
      'PASS',
      `判据先行：${srcChanged.length} 个 src 改动 ↔ ${testChanged.length} 个测试改动（同包覆盖或豁免 ${srcChanged.length}/${srcChanged.length}）`,
    );
  } else {
    add('F4', 'PASS', '本次无 src 改动（纯文档/脚本/CI），判据先行不适用但已记录（0 src）');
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
    console.log(`\n${fails.length === 0 ? 'PASS' : 'FAIL'}：${results.filter((r) => r.status !== 'FAIL').length}/${results.length} 项通过`);
  }
  process.exit(fails.length === 0 ? 0 : 1);
}
