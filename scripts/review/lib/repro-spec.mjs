/**
 * repro-spec.mjs — finding → 复现判据（repro spec）· 轮 55 · R55-C1。
 *
 * 对标差距 4（finding → 捕获测试）：Greptile TREX 在沙箱跑 PR 分支抓运行时 bug、
 * Sonar AI CodeFix 给每条 finding 附可应用修复 —— 两者的共同点是**断言来源 =
 * 失败复现**（先跑红 → 修复 → 跑绿），不是 TODO 骨架。
 *
 * CodeLens 的现状：`cross-review.mjs` 出 1509 条 finding（rule / file / line /
 * symbol / evidence 都是机读字段），但产出后**没有下游消费者** —— 修没修、有没有
 * 回潮，没有任何 check 能回答。
 *
 * 本模块只做一件事：把**可机读 finding**（有 rule + file + line）翻成一条最小复现判据：
 *   - 度量族（4 条）：`kind='metric'`，阈值引用引擎 `THRESHOLDS` 同一常量
 *     （`Q2L-high-cyclomatic` → cyclomatic < 16 等），定位目标函数算指标；
 *   - 其余单文件规则（25 条）：`kind='rule-hit'`，重跑该规则，仍命中该行 = 复现成立；
 *   - 项目级 / 综合规则（`X2L-cross-hotspot` / `Q2L-import-cycle`）：`unsupported-rule`
 *     —— 它们不在单文件规则表里，硬生成 = 假判据，宁可如实跳过。
 *
 * 边界（不得越界）：
 *   - **不改 gate 口径**：复现判据不参与 `cross-review --gate`，也不删 / 不丢 finding。
 *   - **只对可机读 finding 生成**：缺 rule / file / 非正整数 line 一律 `not-machine-readable`。
 *   - **不污染 rsi-tick 候选计数**：产物是 `.repro.mjs` / `manifest.json`（永不 `.spec.json`），
 *     out-dir 落 `server/candidates` 一律拒绝（见 repro-test.mjs 的护栏）。
 *   - 行号锚定：`rule-hit` 以 `file:line` 为锚；修复若引起行号漂移，判据转 green
 *     （应重跑 cross-review 重新生成）—— 这是「先红后绿」口径的已知边界。
 *     R57-C2（差距 11）：`--verify` 会识别漂移 —— 该行不再命中但**同规则仍命中同文件
 *     其他行** → `drifted`（不是真修，不销账）；路径级元数据不可得时维持 file:line + 漂移识别。
 */
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { buildFileContext, computeMetrics, functionName, loadTypeScript } from './ast.mjs';
import { RULES as RULES_A } from '../rules/logic-to-quality.mjs';
import { RULES as RULES_B, THRESHOLDS } from '../rules/quality-to-logic.mjs';

export const SCHEMA = 'codelens-repro/v1';
export const MANIFEST_SCHEMA = 'codelens-repro-manifest/v1';
export const VERIFY_SCHEMA = 'codelens-repro-verify/v1';

/** 度量族模板：阈值**引用**引擎 THRESHOLDS（同一事实源；--check 防漂移）。 */
export const METRIC_TEMPLATES = {
  'Q2L-high-cyclomatic': { metric: 'cyclomatic', thresholdKey: 'HIGH_CYCLOMATIC' },
  'Q2L-deep-nesting': { metric: 'maxDepth', thresholdKey: 'DEEP_NESTING' },
  'Q2L-long-function': { metric: 'lineCount', thresholdKey: 'LONG_FUNCTION' },
  'Q2L-many-params': { metric: 'paramCount', thresholdKey: 'MANY_PARAMS' },
};

/** 项目级 / 综合规则（不在单文件规则表里）→ 不生成，如实跳过。 */
export const UNSUPPORTED_RULES = ['X2L-cross-hotspot', 'Q2L-import-cycle'];

const RULE_BY_ID = new Map([...RULES_A, ...RULES_B].map((r) => [r.id, r]));
const SEV_ORDER = { P0: 0, P1: 1, P2: 2, P3: 3 };

/** 可机读 = 有 rule + file + 正整数 line（这三项就是「最小复现」的锚）。 */
export function isMachineReadable(finding) {
  if (!finding || typeof finding !== 'object') return false;
  if (typeof finding.rule !== 'string' || !finding.rule.trim()) return false;
  if (typeof finding.file !== 'string' || !finding.file.trim()) return false;
  if (!Number.isInteger(finding.line) || finding.line < 1) return false;
  return true;
}

/** finding → spec（纯函数）。返回 `{ ok:true, spec }` 或 `{ ok:false, reason }`。 */
export function buildReproSpec(finding) {
  if (!isMachineReadable(finding)) return { ok: false, reason: 'not-machine-readable' };
  const rule = finding.rule.trim();
  const base = {
    schema: SCHEMA,
    rule,
    severity: String(finding.severity || 'P3').toUpperCase(),
    file: finding.file,
    line: finding.line,
    symbol: String(finding.symbol || '<expr>'),
    evidence: String(finding.evidence || ''),
  };
  const tpl = METRIC_TEMPLATES[rule];
  if (tpl) {
    const threshold = THRESHOLDS[tpl.thresholdKey];
    if (typeof threshold !== 'number' || !Number.isFinite(threshold)) return { ok: false, reason: 'threshold-missing' };
    return {
      ok: true,
      spec: {
        ...base,
        kind: 'metric',
        metric: { name: tpl.metric, thresholdKey: tpl.thresholdKey, threshold, op: '<' },
        claim: `${rule} @ ${base.file}:${base.line}（${base.symbol}）：${tpl.metric} 必须 < ${threshold}（现在 ≥ 阈值 = 复现成立）`,
      },
    };
  }
  if (UNSUPPORTED_RULES.includes(rule) || !RULE_BY_ID.has(rule)) return { ok: false, reason: 'unsupported-rule' };
  return {
    ok: true,
    spec: {
      ...base,
      kind: 'rule-hit',
      claim: `${rule} @ ${base.file}:${base.line}（${base.symbol}）：该行不得再命中 ${rule}（现在命中 = 复现成立）`,
    },
  };
}

function hash8(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** 文件名 slug（稳定、可读、带 8 位哈希防同名碰撞）。 */
export function slugFor(spec) {
  const tail = String(spec.file).split(/[\\/]/).pop();
  const base = `${spec.rule}__${tail}__${spec.line}`.replace(/[^A-Za-z0-9._-]+/g, '_');
  return `${base}_${hash8(`${spec.rule}|${spec.file}|${spec.line}`)}`;
}

/** 生成可独立运行的判据脚本（node:assert；exit 0 = GREEN / 1 = RED / 2 = 环境错误）。 */
export function renderReproScript(spec) {
  return `#!/usr/bin/env node
// 由 scripts/review/repro-test.mjs 生成（轮 55 · R55-C1 · finding → 复现判据）—— 不要手改，重跑生成器刷新。
// 口径：先红后绿 —— 现在应当 RED（finding 仍在）；修复后转 GREEN。
// 退出码：0 = GREEN（复现不成立）/ 1 = RED（复现成立）/ 2 = 环境错误。
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SPEC = ${JSON.stringify(spec, null, 2)};

function findRepoRoot(start) {
  let dir = start;
  for (let i = 0; i < 12; i++) {
    if (existsSync(join(dir, 'package.json')) && existsSync(join(dir, 'scripts', 'review', 'lib', 'repro-spec.mjs'))) return dir;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

const root = process.env.CODELENS_REPO_ROOT || findRepoRoot(dirname(fileURLToPath(import.meta.url)));
if (!root) {
  console.error('[repro] 找不到仓库根（scripts/review/lib/repro-spec.mjs）；可用 CODELENS_REPO_ROOT 指定');
  process.exit(2);
}
const mod = await import(pathToFileURL(join(root, 'scripts', 'review', 'lib', 'repro-spec.mjs')).href);
const r = mod.runReproSpec(SPEC, { root });
const where = SPEC.rule + ' @ ' + SPEC.file + ':' + SPEC.line;
if (r.ok) {
  console.log('[GREEN] ' + where + ' —— 复现不成立（finding 已消失）｜' + r.detail);
  process.exit(0);
}
console.error('[RED] ' + where + ' —— ' + r.detail);
process.exit(1);
`;
}

/** 在 file:line 处定位目标函数（先按 symbol 同名，再按行号取最内层）。 */
function locateTargetFunction(ctx, ts, spec) {
  const named = [];
  const covering = [];
  for (const fn of ctx.functions) {
    const m = computeMetrics(fn, ts);
    const entry = { fn, startLine: m.startLine, endLine: m.endLine };
    if (functionName(fn, ts) === spec.symbol) named.push(entry);
    if (spec.line >= m.startLine && spec.line <= m.endLine) covering.push(entry);
  }
  if (named.length > 0) {
    named.sort((a, b) => Math.abs(a.startLine - spec.line) - Math.abs(b.startLine - spec.line));
    return named[0].fn;
  }
  if (covering.length === 0) return null;
  covering.sort((a, b) => b.startLine - a.startLine || a.endLine - b.endLine);
  return covering[0].fn;
}

/**
 * 跑一条复现判据：`{ ok:true }` = GREEN（复现不成立），`{ ok:false }` = RED（复现成立）。
 * 这些判据是「先红后绿」的：finding 还在 → 红；修好了 → 绿。
 */
export function runReproSpec(spec, opts = {}) {
  const root = opts.root || process.cwd();
  if (!spec || spec.schema !== SCHEMA) return { ok: false, kind: 'invalid', detail: `spec schema 不符（需 ${SCHEMA}）` };
  if (!isMachineReadable(spec)) return { ok: false, kind: 'invalid', detail: 'spec 不可机读（缺 rule / file / line）' };
  const abs = isAbsolute(spec.file) ? spec.file : join(root, spec.file);
  if (!existsSync(abs)) return { ok: true, kind: spec.kind, detail: `源文件不存在（${spec.file}）→ 触发点已消失` };
  let ts;
  try {
    ts = loadTypeScript(root);
  } catch (err) {
    return { ok: false, kind: 'error', detail: `加载 typescript 失败：${err instanceof Error ? err.message : String(err)}` };
  }
  const ctx = buildFileContext(abs, spec.file, readFileSync(abs, 'utf8'), ts);
  const metricCache = new Map();
  ctx.getMetrics = (fn) => {
    if (!metricCache.has(fn)) metricCache.set(fn, computeMetrics(fn, ts));
    return metricCache.get(fn);
  };

  if (spec.kind === 'metric') {
    const threshold = spec.metric?.threshold;
    if (typeof threshold !== 'number' || !Number.isFinite(threshold)) {
      return { ok: false, kind: 'metric', detail: 'metric.threshold 非有限数（spec 坏了）' };
    }
    const fn = locateTargetFunction(ctx, ts, spec);
    if (!fn) return { ok: true, kind: 'metric', detail: '目标函数不存在（已删除 / 改名 / 拆分）→ 复现不成立' };
    const value = computeMetrics(fn, ts)[spec.metric.name];
    const ok = typeof value === 'number' && Number.isFinite(value) && value < threshold;
    return { ok, kind: 'metric', value, threshold, detail: `${spec.metric.name}=${value}（判据 < ${threshold}）` };
  }

  if (spec.kind === 'rule-hit') {
    const rule = RULE_BY_ID.get(spec.rule);
    if (!rule) return { ok: false, kind: 'rule-hit', detail: `未知规则 ${spec.rule}` };
    let hits;
    try {
      hits = rule.check(ctx) || [];
    } catch (err) {
      return { ok: false, kind: 'error', detail: `规则执行失败：${err instanceof Error ? err.message : String(err)}` };
    }
    const list = Array.isArray(hits) ? hits : [];
    // R106-C1：口径对齐 R101-C1「有据静默」——rule.check 命中项带 `silenced: true` 时，
    // cross-review 已把它从 active findings 摘出（放行）；复现判据必须同口径，
    // 否则同一口径两本账给出相反读数（判据塔放行 / 判据永不转绿 = 假红）。
    const silencedAtLine = list.some((h) => h.line === spec.line && h.silenced === true);
    const active = list.filter((h) => h.silenced !== true);
    const hit = active.find((h) => h.line === spec.line);
    // R57-C2（差距 11）：同文件其他命中行 —— 「该行不再命中但别处仍命中」= 疑似行号漂移。
    // R106-C1：只算 active 命中（有据静默行不是真红，不能当漂移信号）。
    const otherLines = [...new Set(active.map((h) => h.line).filter((l) => Number.isInteger(l) && l !== spec.line))].sort((a, b) => a - b);
    return {
      ok: !hit,
      kind: 'rule-hit',
      detail: hit
        ? `仍命中 ${spec.rule} @ ${spec.file}:${spec.line}（${hit.evidence || '<no evidence>'}）`
        : silencedAtLine
          ? `该行命中已判有据静默（R101-C1 口径）→ 复现不成立 ${spec.rule} @ ${spec.file}:${spec.line}`
          : `该行不再命中 ${spec.rule}`,
      otherLines,
    };
  }

  return { ok: false, kind: 'invalid', detail: `未知 spec.kind（${String(spec.kind)}）` };
}

/** 从 findings 里挑可生成的（机读 ∩ 有模板），按严重级 → 规则 → 文件 → 行号排序。 */
export function selectFindings(list, opts = {}) {
  const all = Array.isArray(list) ? list : [];
  const readable = all.filter(isMachineReadable);
  const rule = opts.rule ? String(opts.rule) : null;
  const sevs = Array.isArray(opts.severity) && opts.severity.length > 0 ? opts.severity.map((s) => String(s).toUpperCase()) : null;
  const eligible = [];
  let skipped = 0;
  for (const f of readable) {
    if (rule && f.rule !== rule) continue;
    if (sevs && !sevs.includes(String(f.severity || 'P3').toUpperCase())) continue;
    const built = buildReproSpec(f);
    if (!built.ok) {
      skipped += 1;
      continue;
    }
    eligible.push({ finding: f, spec: built.spec });
  }
  eligible.sort(
    (a, b) =>
      (SEV_ORDER[a.spec.severity] ?? 9) - (SEV_ORDER[b.spec.severity] ?? 9) ||
      a.spec.rule.localeCompare(b.spec.rule) ||
      a.spec.file.localeCompare(b.spec.file) ||
      a.spec.line - b.spec.line,
  );
  const limit = Number.isInteger(opts.limit) ? opts.limit : 5;
  const selected = limit > 0 ? eligible.slice(0, limit) : eligible;
  return {
    total: all.length,
    machineReadable: readable.length,
    notMachineReadable: all.length - readable.length,
    eligible: eligible.length,
    skipped,
    selected,
  };
}

/** 模板自检（`--check`）：模板规则在引擎表里 + 阈值键在 THRESHOLDS 里（防两处事实源漂移）。 */
export function checkTemplates() {
  const problems = [];
  for (const [rule, tpl] of Object.entries(METRIC_TEMPLATES)) {
    if (!RULE_BY_ID.has(rule)) problems.push(`模板规则不在引擎规则表里：${rule}`);
    const v = THRESHOLDS[tpl.thresholdKey];
    if (typeof v !== 'number' || !Number.isFinite(v)) problems.push(`THRESHOLDS.${tpl.thresholdKey} 缺失（${rule}）`);
  }
  for (const rule of UNSUPPORTED_RULES) {
    if (RULE_BY_ID.has(rule)) problems.push(`${rule} 在 UNSUPPORTED_RULES 里，但它其实在单文件规则表里（应进模板）`);
  }
  const ruleHit = [...RULE_BY_ID.keys()].filter((id) => !METRIC_TEMPLATES[id]).length;
  return { ok: problems.length === 0, problems, metric: Object.keys(METRIC_TEMPLATES).length, ruleHit, unsupported: UNSUPPORTED_RULES.length };
}

// 复检与 agent 任务单渲染在 ./repro-verify.mjs（行数棘轮拆分）；这里 re-export
// 保持原 API 不变（测试 / repro-test.mjs 仍从本模块 import 这两个名字）。
export { verifyManifest, renderAgentPrompt } from './repro-verify.mjs';
