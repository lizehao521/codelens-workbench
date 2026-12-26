#!/usr/bin/env node
/**
 * repro-test.mjs — finding → 复现判据生成器 · 轮 55 · R55-C1（对标差距 4）。
 *
 * 用法（cwd=仓库根）：
 *   node scripts/review/cross-review.mjs --json docs/review/cross-review.json
 *   node scripts/review/repro-test.mjs --report docs/review/cross-review.json --run
 *   node scripts/review/repro-test.mjs --report docs/review/cross-review.json --rule Q2L-high-cyclomatic --limit 3 --run
 *   node scripts/review/repro-test.mjs --report <报告.json> --severity P1 --out-dir docs/review/repro --json
 *   node scripts/review/repro-test.mjs --check      # 模板自检（模板 ↔ 引擎阈值防漂移）
 *   node scripts/review/repro-test.mjs --verify     # 复检（R56-C1）：读 manifest 逐条重跑（只读）
 *   node scripts/review/repro-test.mjs --verify --manifest <manifest.json> --json
 *   node scripts/review/repro-test.mjs --verify --prompt   # 执行 agent 任务单（R57-C4 · 只读生成）
 *
 * 复检口径（R56-C1 · 差距 4 回看）：manifest 的 state 是生成时刻的快照；`--verify`
 * 只读复检「上一轮 RED 的判据现在是否仍成立」—— 仍红 = 复现成立（exit 0）；
 * 已转绿 = fixed（exit 1，有变化，人工确认后才销账）；error = spec 坏 / 未知规则（exit 1）。
 * R57-C2（差距 11）：fixed 里再分 `drifted` —— 该行不再命中但同规则仍命中同文件其他行
 * （行号漂移，不是真修；同样 exit 1 不销账）。
 *
 * 口径（与用户授权的轮 55 指令一致）：
 *   - **只对可机读 finding 生成**（有 rule + file + 正整数 line）；其余如实跳过（skipped）。
 *   - 断言来源 = **失败复现（先红后绿）**：生成的 `.repro.mjs` 现在应当 RED（finding 还在），
 *     修好之后转 GREEN；`--run` 会把每条真跑一遍并记下 state（red / green / error / not-run）。
 *   - **不污染 rsi-tick 候选计数**：out-dir 落 `server/candidates` 一律拒绝（exit 2）；
 *     产物是 `.repro.mjs` + `manifest.json`，永不 `.spec.json`。
 *   - **不改 gate 口径**：本工具只读 cross-review 的报告 JSON，不写 review-baseline.json。
 *
 * 退出码：0 成功 / 1 没有可生成的 finding（或 --check 不过、或 --run 出 error）/ 2 用法或读取错误 / 护栏拒绝
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MANIFEST_SCHEMA,
  VERIFY_SCHEMA,
  checkTemplates,
  renderAgentPrompt,
  renderReproScript,
  selectFindings,
  slugFor,
  verifyManifest,
} from './lib/repro-spec.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const CANDIDATES_DIR = resolve(ROOT, 'server', 'candidates');

function parseArgs(argv) {
  const a = {
    report: null,
    outDir: 'docs/review/repro',
    rule: null,
    severity: [],
    limit: 5,
    run: false,
    json: false,
    check: false,
    verify: false,
    manifest: null,
    prompt: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const s = argv[i];
    if (s === '--report') a.report = argv[++i];
    else if (s === '--out-dir') a.outDir = argv[++i];
    else if (s === '--rule') a.rule = argv[++i];
    else if (s === '--severity') a.severity = String(argv[++i] ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    else if (s === '--limit') a.limit = Number(argv[++i]);
    else if (s === '--run') a.run = true;
    else if (s === '--json') a.json = true;
    else if (s === '--check') a.check = true;
    else if (s === '--verify') a.verify = true;
    else if (s === '--manifest') a.manifest = argv[++i];
    else if (s === '--prompt') a.prompt = true;
    else if (s === '--help' || s === '-h') a.help = true;
    else {
      console.error(`未知参数: ${s}`);
      process.exit(2);
    }
  }
  return a;
}

/** 仓库相对显示路径（出仓 → 原样绝对路径）。 */
function displayPath(abs) {
  const rel = relative(ROOT, abs).replace(/\\/g, '/');
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return abs;
  return rel;
}

/** 护栏：out-dir 不得落在 server/candidates（否则会被 rsi-tick 计成候选）。 */
function insideCandidates(abs) {
  const rel = relative(CANDIDATES_DIR, abs);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('用法: node scripts/review/repro-test.mjs --report <cross-review.json> [--out-dir docs/review/repro] [--rule <id>] [--severity P0,P1] [--limit N] [--run] [--json] | --check | --verify [--manifest <path>] [--prompt] [--json]');
    return;
  }
  if (args.check) {
    const r = checkTemplates();
    if (!r.ok) {
      console.error('[FAIL] 复现判据模板自检未通过：');
      for (const p of r.problems) console.error(`  - ${p}`);
      process.exit(1);
    }
    console.log(`[OK] 复现判据模板：${r.metric} 度量 / ${r.ruleHit} 规则命中 / ${r.unsupported} 不支持（项目级 · 如实跳过）`);
    return;
  }
  if (args.verify || args.prompt) {
    const manifestAbs = isAbsolute(args.manifest || '') ? resolve(args.manifest) : resolve(ROOT, args.manifest || 'docs/review/repro/manifest.json');
    let manifest;
    try {
      manifest = JSON.parse(readFileSync(manifestAbs, 'utf8'));
    } catch (err) {
      console.error(`[ERR] 读取 manifest 失败 ${displayPath(manifestAbs)}: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(2);
    }
    const r = verifyManifest(manifest, { root: ROOT });
    if (r.problems && r.counts.entries === 0) {
      console.error(`[ERR] manifest 结构不对：${r.problems.join('；')}`);
      process.exit(2);
    }
    const result = {
      schema: VERIFY_SCHEMA,
      verifiedAt: new Date().toISOString(),
      manifest: displayPath(manifestAbs),
      counts: r.counts,
      drifted: r.drifted,
      entries: r.entries,
      // R58-C4（差距 9 续）：闭环元数据（只读）—— 消费方 / 关闭条件 / 当前读数 / 可关闭。
      // 不自动销账口径不变：fixed / drifted 仍须人工确认（readyToClose 只看 stillRed / error）。
      closure: {
        verifyCommand: 'node scripts/review/repro-test.mjs --verify',
        consumer: 'execution-agent',
        closeWhen: 'stillRed==0 && error==0（fixed / drifted 经人工确认才销账）',
        open: r.counts.stillRed,
        fixed: r.counts.fixed,
        drifted: r.drifted ? r.drifted.length : 0,
        error: r.counts.error,
        readyToClose: r.counts.stillRed === 0 && r.counts.error === 0,
      },
    };
    if (args.prompt) {
      // R57-C4（差距 9 续 / 13）：只读生成「执行 agent 任务单」——不写盘、不改 manifest、不改码。
      const prompt = renderAgentPrompt(r);
      if (args.json) {
        result.prompt = prompt;
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(prompt);
      }
    } else if (args.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      const driftCount = r.drifted ? r.drifted.length : 0;
      console.log(`复现复检：${r.counts.entries} 条 → 仍红 ${r.counts.stillRed} / 已转绿 ${r.counts.fixed}（其中疑似漂移 ${driftCount}）/ 错误 ${r.counts.error}（${displayPath(manifestAbs)}）`);
      for (const e of r.entries) {
        const tag = e.state === 'still-red' ? 'STILL-RED' : e.state === 'fixed' ? 'FIXED' : e.state === 'drifted' ? 'DRIFTED' : 'ERROR';
        console.log(`  [${tag}] ${e.slug} — ${e.detail}`);
      }
      console.log(r.ok ? '（全部仍红 = 复现成立，与生成时口径一致）' : '（有变化：已转绿 = 修复可能已落地 → 人工确认后销账；DRIFTED = 行号漂移非真修；error 需查）—— 不自动销账');
    }
    if (!r.ok) process.exit(1);
    return;
  }
  if (!args.report) {
    console.error('缺少 --report <cross-review 报告 JSON>（或 --check / --help）');
    process.exit(2);
  }

  let doc;
  try {
    doc = JSON.parse(readFileSync(isAbsolute(args.report) ? args.report : resolve(ROOT, args.report), 'utf8'));
  } catch (err) {
    console.error(`[ERR] 读取报告失败 ${args.report}: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }
  const findings = Array.isArray(doc) ? doc : Array.isArray(doc.findings) ? doc.findings : null;
  if (!findings) {
    console.error(`[ERR] 报告里没有 findings 数组：${args.report}`);
    process.exit(2);
  }

  const outDirAbs = isAbsolute(args.outDir) ? resolve(args.outDir) : resolve(ROOT, args.outDir);
  if (insideCandidates(outDirAbs)) {
    console.error('[拒绝] out-dir 落在 server/candidates：会污染 rsi-tick 候选计数（候选只认 server/candidates/*.spec.json）—— 换一个 out-dir。');
    process.exit(2);
  }

  const sel = selectFindings(findings, { rule: args.rule, severity: args.severity, limit: args.limit });
  const counts = {
    findings: sel.total,
    machineReadable: sel.machineReadable,
    notMachineReadable: sel.notMachineReadable,
    eligible: sel.eligible,
    skipped: sel.skipped,
    selected: sel.selected.length,
    red: 0,
    green: 0,
    error: 0,
    notRun: 0,
  };
  if (sel.selected.length === 0) {
    console.error(
      `[空] 没有可生成的 finding（输入 ${sel.total} 条 / 机读 ${sel.machineReadable} 条 / 不可机读 ${sel.notMachineReadable} 条 / 不可生成 ${sel.skipped} 条${args.rule ? ` / 规则 ${args.rule}` : ''}）`,
    );
    process.exit(1);
  }

  mkdirSync(outDirAbs, { recursive: true });
  const entries = [];
  for (const { spec } of sel.selected) {
    const abs = join(outDirAbs, `${slugFor(spec)}.repro.mjs`);
    writeFileSync(abs, renderReproScript(spec));
    let state = 'not-run';
    let detail = '';
    if (args.run) {
      const r = spawnSync(process.execPath, [abs], {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: 120_000,
        env: { ...process.env, CODELENS_REPO_ROOT: ROOT },
      });
      state = r.status === 0 ? 'green' : r.status === 1 ? 'red' : 'error';
      detail = String(r.status === 0 ? r.stdout : r.stderr).trim().split('\n')[0] ?? '';
    }
    if (state === 'red') counts.red += 1;
    else if (state === 'green') counts.green += 1;
    else if (state === 'error') counts.error += 1;
    else counts.notRun += 1;
    entries.push({ slug: slugFor(spec), file: displayPath(abs), state, detail, spec });
  }

  const manifest = {
    schema: MANIFEST_SCHEMA,
    generatedAt: new Date().toISOString(),
    report: typeof args.report === 'string' ? args.report : null,
    outDir: displayPath(outDirAbs),
    counts,
    entries,
  };
  const manifestPath = join(outDirAbs, 'manifest.json');
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

  if (args.json) {
    console.log(JSON.stringify(manifest, null, 2));
  } else {
    console.log(`复现判据生成：选中 ${counts.selected} / 机读 ${counts.machineReadable} / 不可机读 ${counts.notMachineReadable} / 不可生成 ${counts.skipped}（输入 ${counts.findings} 条）`);
    for (const e of entries) {
      const tag = e.state === 'red' ? 'RED  ' : e.state === 'green' ? 'GREEN' : e.state === 'error' ? 'ERROR' : '     ';
      console.log(`  [${tag}] ${e.spec.rule} @ ${e.spec.file}:${e.spec.line} → ${e.file}`);
      if (e.detail) console.log(`          ${e.detail}`);
    }
    console.log(`manifest → ${displayPath(manifestPath)}（RED ${counts.red} / GREEN ${counts.green} / ERROR ${counts.error} / 未跑 ${counts.notRun}）`);
    console.log('（先红后绿：RED = 复现成立（finding 仍在）；修好后转 GREEN）');
  }
  if (counts.error > 0) process.exit(1);
}

main();
