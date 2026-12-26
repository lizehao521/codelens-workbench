/**
 * repro-verify.mjs — 复现判据复检 + 执行 agent 任务单渲染（从 lib/repro-spec.mjs 拆出）。
 *
 * 职责：复检编排（verifyManifest）与只读任务单生成（renderAgentPrompt）。
 * 单条判据的执行语义（runReproSpec / slugFor / SCHEMA）仍在 lib/repro-spec.mjs，
 * 本模块只消费，不改「先红后绿」口径。行数棘轮 R9-RA-C8 拆分，逻辑零改写。
 */
import { RULES as RULES_A } from '../rules/logic-to-quality.mjs';
import { RULES as RULES_B } from '../rules/quality-to-logic.mjs';
import { runReproSpec, slugFor } from './repro-spec.mjs';

const RULE_BY_ID = new Map([...RULES_A, ...RULES_B].map((r) => [r.id, r]));

/**
 * 复检（R56-C1 · 差距 4 回看）：读 manifest → 逐条重跑 → 报 still-red / fixed / error。
 *
 * 只读：不写 manifest、不改 .repro.mjs。`ok=true` 仅当「全部仍红且无 error」=
 * 与生成时口径一致（复现成立）。fixed（已转绿）**不自动销账**——可能修好了，
 * 也可能只是行号漂移（见 repro-spec 头部「行号锚定」边界）→ 必须人工确认。
 *
 * R57-C2（差距 11）：`fixed` 里再分出一类 `drifted` —— rule-hit 判据该行不再命中、
 * 但同规则仍命中同文件其他行（行号漂移，不是真修）。counts 形状不变（fixed 含 drifted，
 * 保护 R56 判据的 toEqual），`drifted` 数组单列；ok 口径不变（有 drifted → ok=false → exit 1）。
 */
export function verifyManifest(manifest, opts = {}) {
  const root = opts.root || process.cwd();
  const entries = manifest && Array.isArray(manifest.entries) ? manifest.entries : null;
  if (!entries) {
    return {
      ok: false,
      problems: ['manifest.entries 不是数组（manifest 坏了 / 不是 repro manifest）'],
      counts: { entries: 0, stillRed: 0, fixed: 0, error: 0 },
      entries: [],
    };
  }
  const counts = { entries: entries.length, stillRed: 0, fixed: 0, error: 0 };
  const out = [];
  const drifted = [];
  for (const e of entries) {
    const spec = e && typeof e === 'object' ? e.spec : null;
    const slug = String((e && e.slug) || (spec ? slugFor(spec) : '<unknown>'));
    if (!spec || typeof spec !== 'object') {
      counts.error += 1;
      out.push({ slug, state: 'error', detail: 'entry 缺 spec' });
      continue;
    }
    const r = runReproSpec(spec, { root });
    const bad =
      r.kind === 'error' ||
      r.kind === 'invalid' ||
      (r.kind === 'rule-hit' && !RULE_BY_ID.has(String(spec.rule))) ||
      (r.kind === 'metric' && typeof r.threshold !== 'number');
    // R57-C2（差距 11）：不再红 + 同规则仍命中同文件其他行 = 疑似行号漂移（不是真修，不销账）。
    const drift = !bad && r.ok && r.kind === 'rule-hit' && Array.isArray(r.otherLines) && r.otherLines.length > 0;
    const state = bad ? 'error' : !r.ok ? 'still-red' : drift ? 'drifted' : 'fixed';
    if (state === 'still-red') counts.stillRed += 1;
    else if (state === 'fixed' || state === 'drifted') counts.fixed += 1; // fixed = 「不再红」（含漂移）；drifted 另列
    else counts.error += 1;
    if (drift) drifted.push({ slug, rule: String(spec.rule || ''), file: String(spec.file || ''), line: spec.line ?? null, otherLines: r.otherLines });
    const detail = drift
      ? `${r.detail}；但 ${spec.rule} 仍命中同文件其他行 L${r.otherLines.join(', L')} → 疑似行号漂移（非真修，不销账）`
      : r.detail;
    out.push({
      slug,
      state,
      detail,
      rule: String(spec.rule || ''),
      file: String(spec.file || ''),
      line: spec.line ?? null,
      symbol: String(spec.symbol || ''),
      evidence: String(spec.evidence || ''),
    });
  }
  const ok = counts.error === 0 && counts.fixed === 0 && counts.stillRed === counts.entries;
  return { ok, counts, entries: out, drifted };
}

/**
 * 执行 agent 任务单（只读生成 · R57-C4 · 差距 9 续 / 13）。
 *
 * Qodo「agent prompt」的 CodeLens 版本：把 still-red 复现判据 + 规则建议（rule.fix）
 * 打包成可粘贴给任意编码 agent 的 prompt —— **只读生成**（不写盘、不改 manifest、
 * 不改码）：诊断/修复分离不变，CodeLens 只诊断与复验，修复由执行 agent 做。
 */
export function renderAgentPrompt(result) {
  const entries = result && Array.isArray(result.entries) ? result.entries : [];
  const counts = result && result.counts ? result.counts : { entries: entries.length, stillRed: 0, fixed: 0, error: 0 };
  const open = entries.filter((e) => e && e.state === 'still-red');
  const drift = entries.filter((e) => e && e.state === 'drifted');
  const fixed = entries.filter((e) => e && e.state === 'fixed');
  const driftedDetail = result && Array.isArray(result.drifted) ? result.drifted : [];
  const lines = [];
  lines.push('# CodeLens 复现判据 · 执行 agent 任务单（只读生成）');
  lines.push('');
  lines.push('> 诊断/修复分离：CodeLens 只诊断与复验，不改码。请按下列条目修复，改完跑复检命令确认转绿。');
  lines.push('');
  lines.push(`- 复检口径：仍红 ${counts.stillRed} / 不再红 ${counts.fixed}（其中疑似行号漂移 ${drift.length}）/ 错误 ${counts.error}`);
  lines.push('- 复检命令：`node scripts/review/repro-test.mjs --verify`（全仍红 exit 0 · 有变化 exit 1 · 错 exit 2）');
  // R58-C4（差距 9 续）：闭环元数据 —— 消费方 / 关闭条件（只读生成，不含执行保证）。
  lines.push('- 消费方：执行 agent（修复方）｜复检方：CodeLens `repro-test.mjs --verify`');
  lines.push('- 关闭条件：复检该条目为 `fixed`（且非 `drifted`）→ 人工确认后才销账；`still-red` = 未修好；`drifted` = 行号漂移（不销账）');
  lines.push('');
  lines.push(`## 待修复（still-red 复现判据 ${open.length} 条）`);
  lines.push('');
  if (open.length === 0) lines.push('（无）');
  open.forEach((e, i) => {
    const rule = RULE_BY_ID.get(String(e.rule));
    lines.push(`${i + 1}. [${rule?.severity || 'P?'}] \`${e.rule}\` @ \`${e.file}:${e.line}\`${e.symbol ? `（\`${e.symbol}\`）` : ''}`);
    if (e.evidence) lines.push(`   - 证据：\`${e.evidence}\``);
    if (e.detail) lines.push(`   - 判据：${e.detail}`);
    if (rule && rule.fix) lines.push(`   - 建议：${rule.fix}`);
  });
  if (drift.length > 0) {
    lines.push('');
    lines.push(`## 疑似行号漂移（${drift.length} 条 · 不自动销账）`);
    lines.push('');
    for (const e of drift) {
      const d = driftedDetail.find((x) => x && x.slug === e.slug);
      const other = d && Array.isArray(d.otherLines) ? d.otherLines : [];
      lines.push(`- \`${e.rule}\` @ \`${e.file}:${e.line}\`${other.length ? ` → 同规则仍命中 L${other.join(', L')}` : ''}（重跑 cross-review 重新生成判据）`);
    }
  }
  if (fixed.length > 0) {
    lines.push('');
    lines.push(`## 已不再红（${fixed.length} 条 · 人工确认后才销账）`);
    lines.push('');
    for (const e of fixed) lines.push(`- \`${e.rule}\` @ \`${e.file}:${e.line}\``);
  }
  lines.push('');
  lines.push('## 闭环（复检元数据）');
  lines.push('');
  lines.push('- 复检命令：`node scripts/review/repro-test.mjs --verify`（全仍红 exit 0 · 有变化 exit 1 · 错 exit 2）');
  lines.push('- 消费方：execution-agent（本任务单只读生成；修复由消费方执行）');
  lines.push('- 关闭条件：stillRed == 0 且 error == 0，且 fixed 条目经人工确认销账（drifted 不销账）');
  lines.push(`- 当前读数：stillRed ${counts.stillRed} / fixed ${counts.fixed}（其中 drifted ${drift.length}）/ error ${counts.error}`);
  lines.push(`- 可关闭（readyToClose）：${counts.stillRed === 0 && counts.error === 0 ? '是（无 still-red / error）' : '否（仍有 still-red 或 error 待处理）'}`);
  lines.push('');
  lines.push('## 边界');
  lines.push('- 本任务单只读生成：不写盘、不改 manifest、不改 gate 口径、不改码（诊断/修复分离）。');
  lines.push('- 修复后复检：`node scripts/review/repro-test.mjs --verify`（有 fixed / drifted 会 exit 1，人工确认后才销账）。');
  return lines.join('\n') + '\n';
}