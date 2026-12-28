#!/usr/bin/env node
/**
 * cross-review.mjs — 「代码逻辑 ↔ 代码质量」双向审查引擎
 *
 * 两个方向：
 *   A. logic → quality：用逻辑正确性视角审质量（空 catch、== 比较、NaN 比较、
 *      循环内 await、forEach(async)、正则 lastIndex、吞 Promise 等 18 条规则）
 *   B. quality → logic：用质量度量反推逻辑风险（圈复杂度、嵌套深度、超长函数、
 *      any 逃逸、@ts-ignore、死代码、重复块 11 条规则 + 循环依赖分析 1 项）
 *   C. cross：同一函数同时命中 A/B 两个方向 → 升级为「交叉热点」，严重度 P1。
 *
 * 用法（root 目录下）：
 *   node scripts/review/cross-review.mjs                      # 全量扫描 + 控制台摘要
 *   node scripts/review/cross-review.mjs --md review-report/cross-review.md --json review-report/cross-review.json
 *   node scripts/review/cross-review.mjs --changed --base origin/main   # PR 模式：只看变更行
 *   node scripts/review/cross-review.mjs --files a.ts,b.ts    # 范围模式：只审指定文件（R58-C5）
 *   node scripts/review/cross-review.mjs --gate               # 与基线比，新增 P0/P1 即失败（exit 1）
 *   node scripts/review/cross-review.mjs --update-baseline    # 刷新基线（人工动作）
 *
 * 退出码：0 通过 / 1 门禁失败 / 2 用法或环境错误
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { loadTypeScript, buildFileContext, computeMetrics } from './lib/ast.mjs';
import { RULES as RULES_A } from './rules/logic-to-quality.mjs';
import { RULES as RULES_B, analyzeImportCycles } from './rules/quality-to-logic.mjs';
import { mergeFindings } from './lib/merge-findings.mjs';
import { toSarif } from './lib/sarif.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(HERE, '..', '..');

const SCAN_SCOPES = ['server/src', 'client/src', 'desktop/main.cjs', 'desktop/lib'];
const CODE_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-client', 'coverage', '.git', 'candidates']);

const ARGS = parseArgs(process.argv.slice(2));

function parseArgs(argv) {
  const a = {
    root: DEFAULT_ROOT,
    md: null,
    json: null,
    sarif: null,
    changed: false,
    files: null,
    base: process.env.GITHUB_BASE_REF || 'origin/main',
    gate: false,
    baseline: null,
    updateBaseline: false,
    failOn: ['P0', 'P1'],
    top: 20,
    quiet: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const s = argv[i];
    if (s === '--root') a.root = resolve(argv[++i]);
    else if (s === '--md') a.md = resolve(argv[++i]);
    else if (s === '--json') a.json = resolve(argv[++i]);
    else if (s === '--sarif') a.sarif = resolve(argv[++i]);
    else if (s === '--changed') a.changed = true;
    else if (s === '--files') a.files = argv[++i];
    else if (s === '--base') a.base = argv[++i];
    else if (s === '--gate') a.gate = true;
    else if (s === '--baseline') a.baseline = resolve(argv[++i]);
    else if (s === '--update-baseline') a.updateBaseline = true;
    else if (s === '--fail-on') a.failOn = argv[++i].split(',').map((x) => x.trim().toUpperCase());
    else if (s === '--top') a.top = Number(argv[++i]);
    else if (s === '--quiet') a.quiet = true;
    else if (s === '--help' || s === '-h') {
      console.log('用法: node scripts/review/cross-review.mjs [--changed --base ref] [--files <a,b,...>] [--gate] [--md out.md] [--json out.json] [--sarif out.sarif]');
      process.exit(0);
    } else {
      console.error(`未知参数: ${s}`);
      process.exit(2);
    }
  }
  return a;
}

const ROOT = ARGS.root;
const BASELINE_PATH = ARGS.baseline || join(ROOT, 'scripts', 'review', 'review-baseline.json');

function listFiles() {
  const out = [];
  const walk = (abs, rel) => {
    if (!existsSync(abs)) return;
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      if (SKIP_DIRS.has(e.name)) continue;
      const childAbs = join(abs, e.name);
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(childAbs, childRel);
      else if (CODE_EXT.test(e.name) && !e.name.endsWith('.d.ts')) out.push({ abs: childAbs, rel: childRel });
    }
  };
  for (const s of SCAN_SCOPES) {
    const abs = join(ROOT, s);
    if (!existsSync(abs)) continue;
    if (CODE_EXT.test(abs)) out.push({ abs, rel: s });
    else walk(abs, s);
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

/** 解析 git diff 的「新文件行号区间」。失败时返回 null（调用方按 R58-C6 fail-closed）。 */
function changedLinesFromGit() {
  try {
    const raw = execFileSync(
      'git',
      ['-C', ROOT, 'diff', '--unified=0', '--no-color', '--no-renames', ARGS.base, '--', ...SCAN_SCOPES],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const map = new Map();
    let cur = null;
    for (const line of raw.split('\n')) {
      if (line.startsWith('+++ b/')) cur = line.slice(6);
      else if (line.startsWith('@@') && cur) {
        const m = /\+(\d+)(?:,(\d+))?/.exec(line);
        if (!m) continue;
        const start = Number(m[1]);
        const count = m[2] === undefined ? 1 : Number(m[2]);
        if (!map.has(cur)) map.set(cur, new Set());
        const set = map.get(cur);
        for (let i = 0; i < Math.max(count, 1); i++) set.add(start + i);
      }
    }
    return map;
  } catch {
    return null;
  }
}

function gitMeta() {
  const run = (args) => {
    try {
      return execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      return '';
    }
  };
  return { commit: run(['rev-parse', '--short', 'HEAD']), branch: run(['rev-parse', '--abbrev-ref', 'HEAD']) };
}


function parseScopedList(raw) {
  const list = String(raw).split(',').map((s) => s.trim()).filter(Boolean);
  if (list.length === 0) {
    console.error('[拒绝] --files <a,b,...> 需要至少一个仓库相对文件路径');
    process.exit(2);
  }
  return list;
}

function main() {

  const scopedList = ARGS.files ? parseScopedList(ARGS.files) : null;
  if (scopedList && ARGS.changed) {
    console.error('[拒绝] --files 与 --changed 互斥：--files 走指定范围模式，--changed 走 git diff 模式，不能同时用');
    process.exit(2);
  }
  if (scopedList && (ARGS.gate || ARGS.updateBaseline)) {
    console.error('[拒绝] --gate / --update-baseline 需要全量口径：范围扫描把未扫文件当 0 命中 = 静默洗绿基线');
    process.exit(2);
  }

  const ts = loadTypeScript(ROOT);
  const allFiles = listFiles();
  if (scopedList) {
    // 未知路径（含目录）→ exit 2，不静默忽略（静默 = 漏审）。
    const known = new Set(allFiles.map((f) => f.rel));
    const missing = scopedList.filter((f) => !known.has(f));
    if (missing.length > 0) {
      console.error(`[拒绝] --files 含不在扫描范围的路径: ${missing.join(', ')}；--files <a,b,...> 只收仓库相对文件路径（扫描范围 ${SCAN_SCOPES.join(', ')}）`);
      process.exit(2);
    }
  }

  // R58-C6：--changed 且 diff 不可得 → fail-closed，绝不静默退全量。
  const changedMap = ARGS.changed ? changedLinesFromGit() : null;
  if (ARGS.changed && !changedMap) {
    console.error('[拒绝] --changed 需要 git diff（拒绝静默退全量）；无 git 环境请用 --files <a,b,...> 指定本轮改动文件');
    process.exit(2);
  }
  const files = changedMap
    ? allFiles.filter((f) => changedMap.has(f.rel))
    : scopedList
      ? allFiles.filter((f) => scopedList.includes(f.rel))
      : allFiles;

  const contexts = [];
  for (const f of files) {
    let code;
    try {
      code = readFileSync(f.abs, 'utf8');
    } catch {
      continue;
    }
    const ctx = buildFileContext(f.abs, f.rel, code, ts);
    ctx.getMetrics = cacheMetrics(ctx, ts);
    contexts.push(ctx);
  }

  const findings = [];
  const addFrom = (rule, dir) => {
    for (const ctx of contexts) {
      let hits;
      try {
        hits = rule.check(ctx) || [];
      } catch (err) {
        console.error(`[rule-error] ${rule.id} @ ${ctx.relPath}: ${err.message}`);
        continue;
      }
      for (const h of hits) {
        if (changedMap) {
          const lines = changedMap.get(ctx.relPath);
          if (!lines || !lines.has(h.line)) continue; // PR 模式只报变更行
        }
        findings.push({
          rule: rule.id,
          severity: rule.severity,
          direction: dir,
          title: rule.title,
          why: rule.why,
          suggestion: rule.fix,
          file: ctx.relPath,
          line: h.line,
          column: h.column || 1,
          symbol: h.symbol || '<expr>',
          evidence: h.evidence || '',
          silenced: h.silenced === true,
        });
      }
    }
  };
  for (const r of RULES_A) addFrom(r, 'logic->quality');
  for (const r of RULES_B) addFrom(r, 'quality->logic');

  // R101-C1：有据静默命中单独留痕（不进 gate 复算）；active 与 findings 同一数组——分家会让 gate 漏掉循环依赖与热点（假绿）。
  const silencedFindings = findings.filter((f) => f.silenced === true);
  const active = findings.filter((f) => f.silenced !== true);
  // 项目级：循环依赖（只在全量模式跑；changed/scoped 模式跳过避免噪声与范围外误报）
  if (!changedMap && !scopedList) {
    for (const f of analyzeImportCycles(contexts)) active.push(f);
  }

  // ── 交叉：同一函数同时命中两个方向 ───────────────────────────────────────
  const fnIndex = buildFunctionIndex(contexts, ts);
  const byFn = new Map();
  for (const f of active) {
    const fn = locateFunction(fnIndex.get(f.file) || [], f.line);
    if (!fn) continue;
    f.fnKey = `${f.file}#${fn.startLine}`;
    if (!byFn.has(f.fnKey)) byFn.set(f.fnKey, { fn, a: [], b: [] });
    if (f.direction === 'logic->quality') byFn.get(f.fnKey).a.push(f.rule);
    else if (f.direction === 'quality->logic') byFn.get(f.fnKey).b.push(f.rule);
  }
  const hotspots = [];
  for (const [key, v] of byFn) {
    if (v.a.length > 0 && v.b.length > 0) {
      hotspots.push({
        key, file: v.fn.file, symbol: v.fn.name, startLine: v.fn.startLine,
        cyclomatic: v.fn.metrics.cyclomatic, maxDepth: v.fn.metrics.maxDepth, lineCount: v.fn.metrics.lineCount,
        aRules: [...new Set(v.a)], bRules: [...new Set(v.b)],
        score: v.fn.metrics.cyclomatic * (v.a.length + v.b.length),
      });
    }
  }
  hotspots.sort((x, y) => y.score - x.score);
  for (const h of hotspots) {
    active.push({
      rule: 'X2L-cross-hotspot',
      severity: 'P1',
      direction: 'cross',
      title: '交叉热点：逻辑缺陷信号 × 质量风险集中在同一函数',
      why: '该函数同时命中「逻辑→质量」与「质量→逻辑」两个方向的规则，缺陷概率远高于单点命中。',
      suggestion: '优先处理此函数：先修 L2Q 逻辑缺陷，再按 Q2L 拆分降复杂度，并补边界用例。',
      file: h.file,
      line: h.startLine,
      column: 1,
      symbol: h.symbol,
      evidence: `cyclomatic=${h.cyclomatic} depth=${h.maxDepth} lines=${h.lineCount} A=[${h.aRules.join(',')}] B=[${h.bRules.join(',')}]`,
      hotspotKey: h.key,
    });
  }

  // ── 汇总 ────────────────────────────────────────────────────────────────
  const SEV_ORDER = { P0: 0, P1: 1, P2: 2, P3: 3 };
  active.sort((a, b) => (SEV_ORDER[a.severity] - SEV_ORDER[b.severity]) || a.rule.localeCompare(b.rule) || a.file.localeCompare(b.file) || a.line - b.line);

  const bySeverity = { P0: 0, P1: 0, P2: 0, P3: 0 };
  const byDirection = { 'logic->quality': 0, 'quality->logic': 0, cross: 0 };
  const byRule = {};
  for (const f of active) {
    bySeverity[f.severity] = (bySeverity[f.severity] || 0) + 1;
    byDirection[f.direction] = (byDirection[f.direction] || 0) + 1;
    if (!byRule[f.rule]) byRule[f.rule] = { count: 0, severity: f.severity, direction: f.direction, title: f.title || '' };
    byRule[f.rule].count += 1;
    if (f.title && !byRule[f.rule].title) byRule[f.rule].title = f.title;
  }

  // R53-C1：评审合并层（judge）—— 按 (file,line) 把 findings 聚簇。只进 report/md/控制台，
  // 不改 gate 口径（gate 仍按 rule+file 与基线比较；拿簇比基线会把多行折叠成 1 簇 = 放宽闸门）。
  // R101-C1：聚簇必须在所有 push 完成后（含循环依赖与交叉热点），且 findings 与 active 同源。
  findings.length = 0;
  findings.push(...active);
  const merged = mergeFindings(findings);
  const meta = gitMeta();
  const report = {
    schema: 'codelens-cross-review/v1',
    generatedAt: new Date().toISOString(),
    commit: meta.commit,
    branch: meta.branch,
    mode: scopedList ? 'scoped' : changedMap ? 'changed' : 'full',
    base: changedMap ? ARGS.base : null,
    projectLevel: !changedMap && !scopedList,
    scope: scopedList
      ? { requested: scopedList.length, matched: files.length, files: scopedList.filter((f) => files.some((x) => x.rel === f)) }
      : null,
    scopes: SCAN_SCOPES,
    filesScanned: contexts.length,
    summary: {
      total: active.length, bySeverity, byDirection, byRule, silenced: silencedFindings.length,
      clusters: merged.stats.clusters, mergedDuplicates: merged.stats.merged, multiRuleClusters: merged.stats.multi,
    },
    clusters: merged.clusters,
    hotspots: hotspots.slice(0, Math.max(ARGS.top, 20)),
    findings: active, silencedFindings,
  };
  // ── 门禁 ────────────────────────────────────────────────────────────────
  let gateResult = null;
  if (ARGS.updateBaseline) {
    const byRuleFile = {};
    for (const f of active) {
      if (!byRuleFile[f.rule]) byRuleFile[f.rule] = {};
      byRuleFile[f.rule][f.file] = (byRuleFile[f.rule][f.file] || 0) + 1;
    }
    const baseline = {
      version: 1,
      generatedAt: new Date().toISOString(),
      commit: meta.commit,
      note: '双向审查基线（棘轮）：由 cross-review.mjs --update-baseline 生成，只允许下降。',
      byRuleFile,
    };
    writeFileSync(BASELINE_PATH, JSON.stringify(baseline, null, 2) + '\n');
    console.log(`[baseline] 已写入 ${relative(ROOT, BASELINE_PATH)}（${active.length} 条）`);
  }
  if (ARGS.gate) {
    gateResult = runGate(active, byRule, ARGS);
    report.gate = gateResult;
  }

  // ── 输出 ────────────────────────────────────────────────────────────────
  if (ARGS.json) {
    mkdirSync(dirname(ARGS.json), { recursive: true });
    writeFileSync(ARGS.json, JSON.stringify(report, null, 2));
  }
  if (ARGS.sarif) {
    mkdirSync(dirname(ARGS.sarif), { recursive: true });
    writeFileSync(ARGS.sarif, JSON.stringify(toSarif(report), null, 2));
  }
  const md = toMarkdown(report, ARGS);
  if (ARGS.md) {
    mkdirSync(dirname(ARGS.md), { recursive: true });
    writeFileSync(ARGS.md, md);
  }

  if (!ARGS.quiet) {
    console.log(`\n=== 双向审查（${report.mode}）${contexts.length} 文件 ===`);
    console.log(`合计 ${active.length} 条：P0=${bySeverity.P0} P1=${bySeverity.P1} P2=${bySeverity.P2} P3=${bySeverity.P3}`);
    console.log(`方向：逻辑→质量 ${byDirection['logic->quality']} ｜ 质量→逻辑 ${byDirection['quality->logic']} ｜ 交叉热点 ${byDirection.cross}`);
    console.log(`合并层：${merged.stats.findings} 条 finding → ${merged.stats.clusters} 簇（同行多规则 ${merged.stats.multi} 簇；合并掉 ${merged.stats.merged} 条复读）`);
    const rows = Object.entries(byRule).sort((a, b) => b[1].count - a[1].count);
    for (const [id, v] of rows) console.log(`  ${v.severity} ${id.padEnd(26)} ${String(v.count).padStart(4)}  ${v.title}`);
    if (hotspots.length) {
      console.log(`\n交叉热点 Top 10：`);
      for (const h of hotspots.slice(0, 10)) {
        console.log(`  ${h.file}:${h.startLine} ${h.symbol}  C=${h.cyclomatic} A=${h.aRules.length} B=${h.bRules.length}`);
      }
    }
    if (gateResult) {
      console.log(`\n[gate] ${gateResult.passed ? 'PASS' : 'FAIL'} — 新增违规 ${gateResult.regressions.length} 项（阈值 ${ARGS.failOn.join(',')}）`);
      for (const r of gateResult.regressions.slice(0, 20)) console.log(`  + ${r.severity} ${r.rule} ${r.file} (${r.base}→${r.now})`);
    }
  }

  if (ARGS.gate && gateResult && !gateResult.passed) process.exit(1);
}

function cacheMetrics(ctx, ts) {
  const cache = new Map();
  return (fn) => {
    if (!cache.has(fn)) cache.set(fn, computeMetrics(fn, ts));
    return cache.get(fn);
  };
}

function buildFunctionIndex(contexts, ts) {
  const map = new Map();
  for (const ctx of contexts) {
    const arr = [];
    for (const fn of ctx.functions) {
      const m = ctx.getMetrics(fn);
      const name = fn.name && ts.isIdentifier(fn.name) ? fn.name.text : fnNameFallback(fn, ts);
      arr.push({ file: ctx.relPath, name, startLine: m.startLine, endLine: m.endLine, metrics: m });
    }
    arr.sort((a, b) => a.startLine - b.startLine);
    map.set(ctx.relPath, arr);
  }
  return map;
}

function fnNameFallback(fn, ts) {
  const p = fn.parent;
  if (p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
  if (p && (ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p)) && ts.isIdentifier(p.name)) return p.name.text;
  if (fn.name && ts.isPrivateIdentifier(fn.name)) return fn.name.text;
  return '<anonymous>';
}

function locateFunction(arr, line) {
  for (const f of arr) {
    if (line >= f.startLine && line <= f.endLine) return f;
  }
  return null;
}

function runGate(findings, byRule, args) {
  // PR 增量模式：报告里每一条都是「本次变更行新增」的 → 直接按严重级阻断，不需要基线。
  if (args.changed) {
    const blocking = findings.filter((f) => args.failOn.includes(f.severity));
    const regressions = blocking.map((f) => ({
      rule: f.rule,
      severity: f.severity,
      file: f.file,
      base: 0,
      now: 1,
      delta: 1,
    }));
    return { passed: blocking.length === 0, mode: 'changed', failOn: args.failOn, regressions, blockingCount: blocking.length };
  }
  let baseline = null;
  try {
    baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
  } catch {
    return { passed: true, note: 'baseline 不存在，跳过门禁（请先 --update-baseline 建立基线）', regressions: [] };
  }
  const nowMap = {};
  for (const f of findings) {
    if (!nowMap[f.rule]) nowMap[f.rule] = {};
    nowMap[f.rule][f.file] = (nowMap[f.rule][f.file] || 0) + 1;
  }
  const regressions = [];
  const rules = new Set([...Object.keys(baseline.byRuleFile || {}), ...Object.keys(nowMap)]);
  for (const rule of rules) {
    const base = baseline.byRuleFile?.[rule] || {};
    const now = nowMap[rule] || {};
    const sev = byRule[rule]?.severity || (findings.find((x) => x.rule === rule)?.severity) || 'P2';
    for (const file of new Set([...Object.keys(base), ...Object.keys(now)])) {
      const b = base[file] || 0;
      const n = now[file] || 0;
      if (n > b) regressions.push({ rule, severity: sev, file, base: b, now: n, delta: n - b });
    }
  }
  regressions.sort((a, b) => (a.severity.localeCompare(b.severity) || b.delta - a.delta));
  const blocking = regressions.filter((r) => args.failOn.includes(r.severity));
  return { passed: blocking.length === 0, failOn: args.failOn, regressions, blockingCount: blocking.length };
}


function esc(s) { return String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' '); }

function toMarkdown(report, args) {
  const s = report.summary;
  const lines = [];
  lines.push('# 双向代码审查报告（逻辑 ↔ 质量）');
  lines.push('');
  lines.push(`- 生成时间：${report.generatedAt}`);
  lines.push(`- 提交：\`${report.commit || 'unknown'}\`（${report.branch || '-'}）`);
  lines.push(`- 模式：${report.mode}${report.base ? `（base=${report.base}，仅变更行）` : ''}`);
  lines.push(`- 扫描范围：${report.scopes.join('`, `')}`);
  lines.push(`- 扫描文件：**${report.filesScanned}**`);
  lines.push('');
  lines.push('## 总览');
  lines.push('');
  lines.push('| 严重级 | 数量 | 含义 |');
  lines.push('|---|---|---|');
  lines.push(`| P0 | ${s.bySeverity.P0} | 确定逻辑错误，必须阻断 |`);
  lines.push(`| P1 | ${s.bySeverity.P1} | 高置信缺陷/交叉热点 |`);
  lines.push(`| P2 | ${s.bySeverity.P2} | 需人工确认 |`);
  lines.push(`| P3 | ${s.bySeverity.P3} | 提示/质量债 |`);
  lines.push('');
  lines.push(`方向分布：**逻辑→质量** ${s.byDirection['logic->quality']} 条；**质量→逻辑** ${s.byDirection['quality->logic']} 条；**交叉热点** ${s.byDirection.cross} 条。`);
  lines.push('');
  lines.push('## 规则命中排行');
  lines.push('');
  lines.push('| 严重级 | 规则 | 方向 | 命中 | 说明 |');
  lines.push('|---|---|---|---|---|');
  for (const [id, v] of Object.entries(s.byRule).sort((a, b) => b[1].count - a[1].count)) {
    lines.push(`| ${v.severity} | \`${id}\` | ${v.direction} | ${v.count} | ${esc(v.title)} |`);
  }
  lines.push('');
  lines.push('## 交叉热点（逻辑缺陷 × 质量风险同一函数）Top ' + Math.min(report.hotspots.length, 20));
  lines.push('');
  if (!report.hotspots.length) {
    lines.push('（无）');
  } else {
    lines.push('| # | 位置 | 函数 | 圈复杂度 | 行数 | 逻辑侧规则 | 质量侧规则 | 分数 |');
    lines.push('|---|---|---|---|---|---|---|---|');
    report.hotspots.slice(0, 20).forEach((h, i) => {
      lines.push(`| ${i + 1} | \`${h.file}:${h.startLine}\` | \`${esc(h.symbol)}\` | ${h.cyclomatic} | ${h.lineCount} | ${h.aRules.slice(0, 3).join(', ')} | ${h.bRules.slice(0, 3).join(', ')} | ${h.score} |`);
    });
  }
  lines.push('');
  lines.push('## 合并簇（同一位置多规则 → 一簇）Top 20');
  lines.push('');
  const multiClusters = (report.clusters || []).filter((c) => c.count > 1);
  if (!multiClusters.length) {
    lines.push('（无）');
  } else {
    lines.push('| # | 位置 | 严重级 | 条数 | 规则 | 符号 |');
    lines.push('|---|---|---|---|---|---|');
    multiClusters.slice(0, 20).forEach((c, i) => {
      lines.push(`| ${i + 1} | \`${c.file}:${c.line}\` | ${c.severity} | ${c.count} | ${c.rules.join(', ')} | \`${esc(c.symbols.join(', '))}\` |`);
    });
  }
  lines.push('');
  lines.push('## 明细（按严重级）');
  const groups = ['P0', 'P1', 'P2', 'P3'];
  for (const g of groups) {
    const list = report.findings.filter((f) => f.severity === g && f.rule !== 'X2L-cross-hotspot');
    if (!list.length) continue;
    lines.push('');
    lines.push(`### ${g}（${list.length} 条）`);
    lines.push('');
    const shown = list.slice(0, 200);
    for (const f of shown) {
      lines.push(`- \`${f.file}:${f.line}\` **${f.rule}** \`${esc(f.symbol)}\` — ${esc(f.title)}`);
      lines.push(`  - 证据：\`${esc(f.evidence)}\``);
      lines.push(`  - 建议：${esc(f.suggestion)}`);
    }
    if (list.length > shown.length) lines.push(`- …其余 ${list.length - shown.length} 条见 JSON 报告`);
  }
  if (report.gate) {
    lines.push('');
    lines.push('## 门禁结果');
    lines.push('');
    lines.push(`- 结果：**${report.gate.passed ? 'PASS' : 'FAIL'}**`);
    lines.push(`- 阈值：${(report.gate.failOn || []).join(', ')}`);
    lines.push(`- 新增违规：${report.gate.regressions.length} 条（阻断 ${report.gate.blockingCount ?? 0} 条）`);
    for (const r of report.gate.regressions.slice(0, 30)) {
      lines.push(`  - + ${r.severity} \`${r.rule}\` ${r.file}（${r.base} → ${r.now}）`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

main();
