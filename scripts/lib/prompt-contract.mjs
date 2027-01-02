/**
 * v5.3 提示词契约（条款可判）· 解析 + 机检纯函数（只读、无副作用）。
 * 对象：桌面 `codelens-双循环互审提示词-v5.3.md`（sha256-12 ba5aa8d9ad87）。
 * 口径来源：v5.3 正文 §0（口径）/ §14.1（硬门槛）/ §14.2（软收敛）/ §14.7.2（计数器）/ §16（读数与机检映射）。
 * 用法：被 `scripts/check-prompt-contract.mjs` 调用；不在服务端运行时路径内。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** 一行 markdown 表格 → 单元格数组（尊重 \| 转义）。 */
export function splitRow(line) {
  const s = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return s.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
}

/** 在 lines 里找 startRe 后的第一张表，按 rowRe 过滤；返回单元格数组的数组。 */
export function tableAfter(lines, startRe, rowRe) {
  const i = lines.findIndex((l) => startRe.test(l));
  if (i < 0) return [];
  let j = i;
  while (j < lines.length && !lines[j].startsWith('|')) j += 1;
  const out = [];
  for (; j < lines.length; j += 1) {
    const l = lines[j];
    if (!l.startsWith('|')) break;
    if (/^\|[\s:|-]+\|$/.test(l)) continue;
    if (rowRe && !rowRe.test(l)) continue;
    out.push(splitRow(l));
  }
  return out;
}

const strip = (s) => String(s || '').replace(/\*\*/g, '').replace(/`/g, '').trim();

/** 从 v5.3 正文解析出条款契约（机器可读的「提示词内容为格式」）。 */
export function parsePromptV53(text) {
  const lines = text.split(/\r?\n/);
  const title = lines.find((l) => l.startsWith('# ')) || '';
  const metaLine = lines.find((l) => l.startsWith('> 版本：')) || '';
  const sha12 = crypto.createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 12);

  const hardRows = tableAfter(lines, /^\| # \| 硬门槛 \|/, /^\| H[1-5] \|/);
  const hardGates = hardRows.map((c) => ({
    id: c[0], name: c[1], source: c[2], command: c[3], output: c[4], recheck: c[5], standard: c[6],
  }));

  const softRows = tableAfter(lines, /^\| 指标 \| 计算口径 \|/, /^\| \*\*/);
  const softMetrics = softRows.map((c) => ({
    name: strip(c[0]), formula: c[1], command: c[2], threshold: c[3], evidence: c[4],
  }));

  const readingRows = tableAfter(lines, /^### 16\.1 /, /^\| H[1-5] \|/);
  const readings = readingRows.map((c) => ({ gate: c[0], status: strip(c[1]), reading: c[2], command: c[3], output: c[4] }));

  const mapRows = tableAfter(lines, /^### 16\.2 /, /^\| \d+ \|/);
  const machineMap = mapRows.map((c) => ({ index: c[0], gate: c[1], script: c[2], strength: c[3] }));

  const counterLine = lines.find((l) => l.includes('"round":0') && l.includes('"softConvergence"') === false && l.includes('"consecutiveRounds"')) || lines.find((l) => l.includes('"consecutiveRounds"')) || '';
  let softCounter = null;
  try { softCounter = JSON.parse(strip(counterLine)); } catch { softCounter = null; }

  const fileRows = tableAfter(lines, /^\| 文件 \| 位置 \| 内容 \|/, /^\| `/).map((c) => ({ file: strip(c[0]), pos: strip(c[1]), desc: c[2] }));

  return {
    source: { title, metaLine, sha12, lines: lines.length - (lines[lines.length - 1] === '' ? 1 : 0) },
    hardGates, softMetrics, readings, machineMap, softCounter, files: fileRows,
  };
}

const PATH_RE = /[A-Za-z0-9_.\-/]+\.(?:md|jsonl|ts|mjs)/g;

function existsRel(repoRoot, rel) {
  if (!rel) return false;
  if (rel.includes('*')) {
    const dir = path.dirname(path.join(repoRoot, rel));
    const prefix = path.basename(rel).replace(/\*/g, '');
    try { return fs.readdirSync(dir).some((f) => f.startsWith(prefix)); } catch { return false; }
  }
  return fs.existsSync(path.join(repoRoot, rel));
}

/** 机检：全部通过才 ok=true。返回 { ok, checks:[{id, ok, detail}], contract }。 */
export function checkPromptV53(text, repoRoot) {
  const c = parsePromptV53(text);
  const lines = text.split(/\r?\n/);
  const checks = [];
  const add = (id, ok, detail) => checks.push({ id, ok: !!ok, detail });

  // C01 版本 / 状态行
  add('C01 version-status',
    /v5\.3/.test(c.source.title) && /条款可判/.test(c.source.title) && /状态：候选（D0s）/.test(c.source.metaLine) && /前版：v5\.2/.test(c.source.metaLine),
    '标题含 v5.3 + 条款可判；状态行含「状态：候选（D0s）」「前版：v5.2」');

  // C02 不出现「已复核」
  const claimed = (text.match(/已复核/g) || []).length;
  add('C02 no-claimed-review', claimed === 0, `「已复核」出现 ${claimed} 次（须 0）`);

  // C03 §14.1 硬门槛表：5 行 × 7 列，每行三列非空
  const hgOk = c.hardGates.length === 5 && ['H1', 'H2', 'H3', 'H4', 'H5'].every((id) => c.hardGates.some((g) => g.id === id))
    && c.hardGates.every((g) => g.command && g.output && g.recheck && g.standard);
  add('C03 hard-gates-schema', hgOk, `§14.1 ${c.hardGates.length} 行；取数命令/产出/复检点非空 ${c.hardGates.filter((g) => g.command && g.output && g.recheck).length}/5`);

  // C04 死指针：H5 判据来源不得再是 agent/ 判据注册表
  const h5 = c.hardGates.find((g) => g.id === 'H5');
  add('C04 h5-pointer-fixed', !!h5 && /server\/src\/services\/judge\/criteria\.ts/.test(h5.source) && !/services\/agent\//.test(h5.source),
    'H5 判据来源 = judge/criteria.ts + phase-criteria.ts（旧 agent/ 判据注册表已移除）');

  // C05 指针可达：§14.1 来源 + §14.5 表内路径 → repoRoot 下存在
  const ptrs = new Set();
  for (const g of c.hardGates) for (const m of (g.source.match(PATH_RE) || [])) ptrs.add(m.replace(/[.,]$/, ''));
  for (const f of c.files) {
    let rel = null;
    if (f.pos.includes('*')) rel = null;
    if (f.file.includes('*')) rel = (f.pos === '仓库根' ? f.file : (f.pos.endsWith('/') ? f.pos + f.file : f.pos));
    else if (f.pos === '仓库根') rel = f.file;
    else if (f.pos.endsWith('/')) rel = f.pos + f.file;
    else rel = f.pos;
    ptrs.add(rel);
  }
  for (const f of c.readings) for (const m of (f.output.match(PATH_RE) || [])) ptrs.add(m.replace(/[.,]$/, ''));
  const missing = [...ptrs].filter((p) => !existsRel(repoRoot, p));
  add('C05 pointers-exist', missing.length === 0, `指针 ${ptrs.size} 条；缺失 ${missing.length}${missing.length ? '：' + missing.join(', ') : ''}`);

  // C06 阈值唯一：≤6 / ≤12 / ≤24 只出现在 §0 的「**口径**」那一行
  const hitLines = lines.map((l, i) => (/≤\s?(6|12|24)/.test(l) ? i : -1)).filter((i) => i >= 0);
  const uniqOk = hitLines.length === 1 && /^\*\*口径\*\*/.test(lines[hitLines[0]] || '');
  add('C06 threshold-unique', uniqOk, `命中行 ${hitLines.length}（须 1，且为 §0 口径行）`);

  // C07 §14.2 五指标：每行带 softConvergence.* 字段
  const fields = new Set();
  for (const m of c.softMetrics) for (const mm of (m.command.match(/softConvergence\.[A-Za-z]+/g) || [])) fields.add(mm);
  add('C07 soft-metrics-fields', c.softMetrics.length === 5 && c.softMetrics.every((m) => /softConvergence\.[A-Za-z]+/.test(m.command)) && fields.size >= 5,
    `§14.2 ${c.softMetrics.length} 行；softConvergence 字段 ${fields.size} 个`);

  // C08 计数器 JSON：8 个字段可解析
  const want = ['round', 'newCapabilities', 'criteriaPassRate', 'defectClosureRate', 'structureDebtNew', 'ledgerDrift', 'consecutiveRounds', 'brokenAt'];
  const counterOk = !!c.softCounter && want.every((k) => Object.prototype.hasOwnProperty.call(c.softCounter, k));
  add('C08 soft-counter-json', counterOk, `§14.7.2 JSON 解析 ${c.softCounter ? 'OK' : 'FAIL'}；字段 ${c.softCounter ? Object.keys(c.softCounter).length : 0}/8`);

  // C09 §16.1 读数表：5 行，状态非空；H5 标 达标
  const rd = c.readings;
  const rOk = rd.length === 5 && rd.every((r) => r.status && r.reading && r.command && r.output);
  add('C09 readings-table', rOk, `§16.1 ${rd.length} 行；H5=${(rd.find((r) => r.gate === 'H5') || {}).status || '缺'}`);

  // C10 读数与源文件一致：manual-todo-review §4.2（H1–H4）+ judge-coverage（H5 95.32%）
  let srcOk = false; let srcDetail = '';
  try {
    const mtr = fs.readFileSync(path.join(repoRoot, 'docs/review/manual-todo-review.md'), 'utf8');
    const srcMap = {};
    for (const l of mtr.split(/\r?\n/)) {
      const mm = /^\| (H[1-5]) \| ([^|]+) \|/.exec(l);
      if (mm) srcMap[mm[1]] = strip(mm[2]);
    }
    const jc = fs.readFileSync(path.join(repoRoot, 'docs/review/judge-coverage.md'), 'utf8');
    const pct = (jc.match(/整体行覆盖率：\*\*([\d.]+)%\*\*/) || [])[1] || '';
    const mism = [];
    for (const r of rd) {
      if (r.gate === 'H5') continue;
      if (srcMap[r.gate] !== r.status) mism.push(`${r.gate}:${r.status}≠${srcMap[r.gate]}`);
    }
    const h5r = rd.find((r) => r.gate === 'H5') || {};
    const h5ok = pct && String(h5r.reading || '').includes(pct);
    srcOk = mism.length === 0 && !!h5ok;
    srcDetail = `manual-todo-review H1–H4 ${mism.length ? '不一致：' + mism.join(',') : '一致'}；judge-coverage ${pct}% ${h5ok ? '已对上' : '未对上'}`;
  } catch (e) { srcDetail = `读源失败：${e.message}`; }
  add('C10 readings-vs-source', srcOk, srcDetail);

  // C11 §16.2 六道硬闸 → 机检映射：6 行，力度有值
  const mapOk = c.machineMap.length === 6 && c.machineMap.every((m) => m.strength);
  add('C11 machine-map', mapOk, `§16.2 ${c.machineMap.length} 行（须 6）`);

  // C12 必需章节 / 变更说明存在
  const needSec = ['### 14.1 ', '### 14.2 ', '### 14.3 ', '### 14.5 ', '### 14.7 ', '## 16. 条款可判', '## 附：v5.3 变更说明'];
  const missingSec = needSec.filter((s) => !text.includes(s));
  add('C12 sections-present', missingSec.length === 0, `缺 ${missingSec.length}${missingSec.length ? '：' + missingSec.join(', ') : ''}`);

  return { ok: checks.every((x) => x.ok), checks, contract: c };
}
