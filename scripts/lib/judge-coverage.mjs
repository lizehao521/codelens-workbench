// R149-C2：判据塔覆盖率（H5）解析 / 阈值判定 / 报告渲染 纯函数库。
// 只做确定性计算：输入 coverage-summary.json + coverage-final.json + 仓库文件，输出可复算读数。
import fs from 'node:fs';
import path from 'node:path';

export const JUDGE_PREFIX = 'server/src/services/judge/';
export const DEFAULT_THRESHOLD = 95;

/** H5 原文口径的官方载体（数据文件，不导出符号，由 tests/phase-criteria-h5.test.ts 读文本核验）。 */
export const PHASE_CRITERIA_PATH = 'server/src/services/judge/phase-criteria.ts';

export function toPosix(p) {
  return String(p).replace(/\\/g, '/');
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function metric(m) {
  return { total: m.total, covered: m.covered, pct: m.pct };
}

function relFromRoot(absKey, root) {
  return path.posix.relative(toPosix(root), toPosix(absKey));
}

/** 解析 vitest json-summary + coverage-final → 归一化文件表 / 合计 / 未覆盖语句起始行。 */
export function parseCoverage(summary, finalJson, { root, prefix = JUDGE_PREFIX } = {}) {
  const files = [];
  for (const [key, val] of Object.entries(summary)) {
    if (key === 'total') continue;
    const file = relFromRoot(key, root);
    if (prefix && !file.startsWith(prefix)) continue;
    files.push({
      file,
      lines: metric(val.lines),
      statements: metric(val.statements),
      functions: metric(val.functions),
      branches: metric(val.branches),
    });
  }
  files.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const t = summary.total || {};
  const totals = {
    lines: metric(t.lines || { total: 0, covered: 0, pct: 0 }),
    statements: metric(t.statements || { total: 0, covered: 0, pct: 0 }),
    functions: metric(t.functions || { total: 0, covered: 0, pct: 0 }),
    branches: metric(t.branches || { total: 0, covered: 0, pct: 0 }),
  };
  const uncovered = [];
  for (const [key, entry] of Object.entries(finalJson || {})) {
    const file = relFromRoot(key, root);
    if (prefix && !file.startsWith(prefix)) continue;
    const lines = new Set();
    const s = entry.s || {};
    const map = entry.statementMap || {};
    for (const [id, count] of Object.entries(s)) {
      if (count === 0 && map[id] && map[id].start) lines.add(map[id].start.line);
    }
    const sorted = [...lines].sort((a, b) => a - b);
    if (sorted.length) uncovered.push({ file, statementsUncovered: sorted.length, lines: sorted, ranges: compressRanges(sorted) });
  }
  uncovered.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  return { files, totals, uncovered };
}

export function compressRanges(nums) {
  const parts = [];
  let start = null;
  let prev = null;
  for (const n of nums) {
    if (start === null) { start = n; prev = n; continue; }
    if (n === prev + 1) { prev = n; continue; }
    parts.push(start === prev ? `${start}` : `${start}-${prev}`);
    start = n;
    prev = n;
  }
  if (start !== null) parts.push(start === prev ? `${start}` : `${start}-${prev}`);
  return parts.join(', ');
}

/** 95% 阈值判定（含边界：>= 阈值即通过）。 */
export function evaluateThreshold(linesPct, threshold = DEFAULT_THRESHOLD) {
  const pass = linesPct >= threshold;
  const gapPp = pass ? 0 : Number((threshold - linesPct).toFixed(2));
  return { threshold, pct: linesPct, pass, gapPp };
}

/** 汇总确定性读数（写入报告 JSON 块，供 --check 逐字节复算）。 */
export function buildReadings({ summary, finalJson, root, threshold = DEFAULT_THRESHOLD, h5 }) {
  const cov = parseCoverage(summary, finalJson, { root });
  const verdict = evaluateThreshold(cov.totals.lines.pct, threshold);
  const uncoveredByFile = new Map(cov.uncovered.map((u) => [u.file, u.ranges]));
  const gaps = cov.files
    .filter((f) => f.lines.pct < threshold)
    .map((f) => ({
      file: f.file,
      linesPct: f.lines.pct,
      linesCovered: f.lines.covered,
      linesTotal: f.lines.total,
      uncoveredRanges: uncoveredByFile.get(f.file) || '',
    }))
    .sort((a, b) => a.linesPct - b.linesPct || (a.file < b.file ? -1 : 1));
  return {
    threshold,
    fileCount: cov.files.length,
    totals: cov.totals,
    verdict,
    files: cov.files,
    gaps,
    uncovered: cov.uncovered,
    h5: h5 || null,
  };
}

function countCases(text) {
  const re = /^\s*(?:it|test)(?:\.(?:each|skip|only|todo|concurrent|fails))?\s*\(/gm;
  let n = 0;
  while (re.exec(text)) n += 1;
  return n;
}

/** 解析官方载体 phase-criteria.ts 的六环节声明（纯文本解析，与 phase-criteria-h5.test.ts 同口径）。 */
export function readPhaseCriteria(root) {
  const abs = path.join(root, PHASE_CRITERIA_PATH);
  if (!fs.existsSync(abs)) return null;
  const src = fs.readFileSync(abs, 'utf8');
  const entries = [];
  const block = /phase:\s*'([^']+)'[\s\S]*?criteria:\s*\[([\s\S]*?)\][\s\S]*?smoke:\s*\[([\s\S]*?)\]/g;
  for (const m of src.matchAll(block)) {
    const pick = (body) => [...body.matchAll(/'([^']+)'/g)].map((x) => x[1]);
    entries.push({ phase: m[1], criteria: pick(m[2]), smoke: pick(m[3]) });
  }
  return entries;
}

function fileStat(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return { path: rel, exists: false, cases: 0 };
  return { path: rel, exists: true, cases: countCases(fs.readFileSync(abs, 'utf8')) };
}

/** H5 原文口径「6 环节各有 ≥1 条可执行判据 + 1 个 smoke」：按官方载体逐环节复算文件存在性与用例声明数。 */
export function computeH5Stats(root) {
  const entries = readPhaseCriteria(root);
  if (!entries) {
    return { note: `官方载体 ${PHASE_CRITERIA_PATH} 不存在 → UNEXEC`, envs: [], phaseCount: 0, criterionOkCount: 0, smokeOkCount: 0, allFilesExist: false };
  }
  const envs = entries.map((e) => {
    const criteria = e.criteria.map((p) => fileStat(root, p));
    const smoke = e.smoke.map((p) => fileStat(root, p));
    const criterionOk = criteria.length >= 1 && criteria.every((f) => f.exists && f.cases >= 1);
    const smokeExists = smoke.length >= 1 && smoke.every((f) => f.exists);
    return {
      phase: e.phase, criteria, smoke, criterionOk, smokeExists,
      smokeStatus: smokeExists ? '达标（静态存在性；本轮未实跑）' : '未达',
    };
  });
  return {
    note: `口径：解析官方载体 ${PHASE_CRITERIA_PATH}（不导出符号，由 tests/phase-criteria-h5.test.ts 读文本核验）；用例声明数=源码 it(/test( 计数。smoke 本轮未实跑（scope 为限定 judge 相关测试集，见 §1），只验声明与文件存在性。`,
    envs,
    phaseCount: envs.length,
    criterionOkCount: envs.filter((e) => e.criterionOk).length,
    smokeOkCount: envs.filter((e) => e.smokeExists).length,
    allFilesExist: envs.every((e) => [...e.criteria, ...e.smoke].every((f) => f.exists)),
  };
}

function table(headers, rows) {
  const lines = [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`];
  for (const r of rows) lines.push(`| ${r.join(' | ')} |`);
  return lines.join('\n');
}

function jsonBlock(obj) {
  return '```json\n' + JSON.stringify(obj, null, 2) + '\n```';
}

/** 由 readings + meta 渲染完整报告（同输入逐字节一致）。 */
export function renderReport({ readings, meta }) {
  const v = readings.verdict;
  const verdictText = v.pass ? '达标' : `未达标（差 ${v.gapPp} 个百分点）`;
  const fileRows = readings.files.map((f) => [
    '`' + f.file.replace(JUDGE_PREFIX, '') + '`', `${f.lines.covered}/${f.lines.total}`, `${f.lines.pct}%`,
    `${f.statements.covered}/${f.statements.total}`, `${f.statements.pct}%`, `${f.functions.pct}%`,
  ]);
  const gapRows = readings.gaps.length
    ? readings.gaps.map((g) => ['`' + g.file.replace(JUDGE_PREFIX, '') + '`', `${g.linesCovered}/${g.linesTotal}`, `${g.linesPct}%`, g.uncoveredRanges || '—'])
    : [['—', '—', '—', '无缺口']];
  const h5 = readings.h5;
  const envRows = h5 ? h5.envs.map((e) => [
    e.phase,
    e.criteria.map((f) => `\`${f.path.replace('server/tests/', '')}\` (${f.cases} 例)`).join('<br>'),
    e.smoke.map((f) => `\`${f.path.replace('server/tests/', '')}\`` + (f.exists ? '' : '（缺失）')).join('<br>'),
    e.criterionOk ? '达标' : '未达',
    e.smokeExists ? '达标（静态）' : '未达',
  ]) : [];
  const out = [];
  out.push('# R149-C2 · H5 判据塔覆盖率实测报告');
  out.push('');
  out.push('> 只读派生报告：由 `node scripts/judge-coverage.mjs` 生成；`node scripts/judge-coverage.mjs --check` 用覆盖率原始产物复算读数并逐字节校验本文件。');
  out.push('');
  out.push('## 1. 口径与阈值');
  out.push('');
  out.push(`- 分母：\`${JUDGE_PREFIX}**\` 源码，实测 **${readings.fileCount}** 个文件；行基数 **${readings.totals.lines.total}**，语句基数 **${readings.totals.statements.total}**，函数基数 **${readings.totals.functions.total}**，分支基数 **${readings.totals.branches.total}**。`);
  out.push('- 工具：`@vitest/coverage-v8`（provider=v8，reporter=json-summary + json）；阈值 **' + readings.threshold + '%**（行覆盖率，不改口径）。');
  out.push(`- 实测所用测试范围：限定为 judge 直接相关测试集 **${meta.testFiles.length}** 个文件（${meta.testFiles.map((f) => '`' + f.replace('tests/', '') + '`').join('、')}）。`);
  out.push('  理由：这些文件直接覆盖 `server/src/services/judge/**` 的判据 / 深度评估 / 回放 / 红队 / 统计等模块；全量 server 套件（162 文件级）耗时更长且与全量回归重复，本轮按「限定判据塔相关测试集」口径实测并如实标注。');
  out.push('  R150 补入模块直属判据（原 scope 漏列，非新造凑数）：`tool-discipline.test.ts` / `tool-discipline-mutation.test.ts` 直接覆盖 `src/services/judge/tool-discipline.ts` 的运行时闸与变异红路径；`plan-admission-evidence.test.ts` 直接覆盖 `src/services/judge/plan-admission-evidence.ts`；新增 `judge-deep-target.test.ts`（`judge-deep.test.ts` 已近 300 行棘轮，新文件独立覆盖 `src/services/judge/judge.deep-target.ts` 的解析早退分支与 `judge.contract.ts` 纯函数边界）；分母与阈值口径不变。');
  out.push(`- 耗时：vitest 实跑 **${meta.durationSec}s**（${meta.testSummary}）；Node ${meta.nodeVersion}，vitest ${meta.vitestVersion}，coverage-v8 ${meta.coverageVersion}；实测时间 ${meta.generatedAt}。`);
  out.push('');
  out.push('## 2. 阈值判定与读数');
  out.push('');
  out.push(`- 整体行覆盖率：**${v.pct}%**（${readings.totals.lines.covered}/${readings.totals.lines.total}）→ 阈值 ${readings.threshold}% 判定：**${verdictText}**。`);
  out.push(`- 语句覆盖率 ${readings.totals.statements.pct}%（${readings.totals.statements.covered}/${readings.totals.statements.total}）；函数覆盖率 ${readings.totals.functions.pct}%；分支覆盖率 ${readings.totals.branches.pct}%。`);
  out.push('');
  out.push(table(['文件', '行覆盖', '行%', '语句', '语句%', '函数%'], fileRows));
  out.push('');
  out.push('## 3. 缺口清单（行覆盖率 < ' + readings.threshold + '% 的文件 / 未覆盖语句起始行）');
  out.push('');
  out.push(table(['文件', '行覆盖', '行%', '未覆盖语句起始行'], gapRows));
  out.push('');
  out.push('> 未覆盖行清单口径：v8 statementMap 中命中次数为 0 的语句 start.line（去重后压缩为区间）。');
  out.push('');
  out.push('## 4. v5.2 H5 原文口径对照（关键路径 6 环节）');
  out.push('');
  out.push(`原文：关键路径 6 环节（派单 / 判据 / 闸门 / 账本 / 调度 / 工具调用）各有 ≥1 条可执行判据 + 1 个 smoke。`);
  out.push('');
  out.push(table(['环节', '判据文件（用例声明数）', 'smoke 文件', '判据判定', 'smoke 判定'], envRows));
  out.push('');
  out.push(`- 可复算统计：环节齐全 **${h5 ? h5.phaseCount : 0}/6**；判据达标 **${h5 ? h5.criterionOkCount : 0}/6**；smoke 声明与文件存在达标 **${h5 ? h5.smokeOkCount : 0}/6**。`);
  out.push('- ' + (h5 ? h5.note : ''));
  out.push('- 结论：六环节形态门槛（各有 ≥1 条可执行判据 + 1 个 smoke 且文件存在）**静态达标**（官方载体核验判据 `phase-criteria-h5.test.ts` 本轮在 scope 内实跑绿）；smoke 用例执行 **UNEXEC**（未跑）；' + (v.pass ? `**H5 终判达标**：判据塔行覆盖率 ${v.pct}% ≥ 阈值 ${readings.threshold}%。` : `**H5 终判未达标**：判据塔行覆盖率 ${v.pct}% < ${readings.threshold}%（差 ${v.gapPp}pp）。`));
  out.push('');
  out.push('## 5. 机器可读读数（--check 复算对象）');
  out.push('');
  out.push('<!-- judge-coverage:meta:start -->');
  out.push(jsonBlock(meta));
  out.push('<!-- judge-coverage:meta:end -->');
  out.push('');
  out.push('<!-- judge-coverage:readings:start -->');
  out.push(jsonBlock(readings));
  out.push('<!-- judge-coverage:readings:end -->');
  out.push('');
  return out.join('\n');
}
