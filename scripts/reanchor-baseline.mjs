#!/usr/bin/env node
/**
 * reanchor-baseline.mjs — 受保护路径基线（.self-upgrade/baseline.json）的可执行重锚工具（轮 20 · R20-C1）。
 *
 * 为什么需要它：历史提案写的 `.self-upgrade/guardian.mjs --baseline` 不存在，
 * `server/scripts/check-self-upgrade.mjs --baseline` 是整表重写（要 --allowed/--judge
 * 且覆盖 allowed/allowedHashes/preexistingDirty），不是「只重锚 protected」→ 提案空转。
 *
 * 本工具只做一件事：以与 check-self-upgrade.mjs **同一口径**（受保护前缀 / 仓库相对 key /
 * latin1 无损往返 + CRLF→LF 的 sha256）扫出当前受保护文件，与 baseline.protected 比出三类读数：
 *   drift   —— baseline 里有、现内容 hash 变了（= 已漂移，需重锚）
 *   missing —— baseline 里有、现在文件不在了（= 尺子被删；拒绝自动重锚，必须人工看）
 *   added   —— 现扫到、baseline 里没有（= 新增判据/脚本；纳入属加固尺子）
 * 落盘只改 baseline.protected，写前备份 `baseline.json.bak.<时间戳>`，并追加一条
 * baseline-audit.jsonl（与 server/src/services/rsi/baseline-audit.ts 的 ReanchorAudit 同构）。
 *
 * 用法（cwd=仓库根；缺 --root= 时 cwd 是仓库根就用 cwd，否则回落 REPO_ROOT，见 resolveRoot）：
 *   node scripts/reanchor-baseline.mjs                # 只读体检（默认 dry-run，绝不写盘）
 *   node scripts/reanchor-baseline.mjs --check        # 体检；drift/missing 非零则 exit 1
 *   node scripts/reanchor-baseline.mjs --apply --reason="<人工理由>"   # drift 重锚 + added 纳入
 *   node scripts/reanchor-baseline.mjs --apply-drift-only --reason="..."
 *   node scripts/reanchor-baseline.mjs --apply-added-only --reason="..."
 *   node scripts/reanchor-baseline.mjs --apply-drop-missing --reason="..."   # 摘除已删除的受保护条目（R120-C1）
 *   node scripts/reanchor-baseline.mjs --self-test    # 临时夹具自证（不碰真实 baseline）
 * 可选：--root=<仓库根> --baseline=<baseline.json> --audit=<audit.jsonl> --actor=<谁>
 * 退出码：0 达标 / 1 --check 发现漂移 或 非法用法或被拒绝 / 2 前置不可得或自证失败
 */

import { createHash } from 'node:crypto';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * root 解析口径（R121-C1）：`--root=` > cwd（cwd 是仓库根时）> REPO_ROOT。
 * 不纯用 REPO_ROOT：缺 `--root=` 时「夹具建在 cwd 下」的用法会静默读真实 baseline（轮 120 踩坑）。
 * 不纯用 cwd：`gate-self-tests.test.ts` 以 `cwd=repoRoot` 调 `--self-test`，且 CI 多在 server/ 下跑。
 */
export function resolveRoot(argv) {
  const explicit = argOf(argv, 'root');
  if (explicit) return resolve(explicit);
  const cwd = process.cwd();
  const isRepoRoot = existsSync(join(cwd, '.self-upgrade')) || existsSync(join(cwd, 'server'));
  return isRepoRoot ? resolve(cwd) : REPO_ROOT;
}

/** 受保护前缀（与 server/scripts/check-self-upgrade.mjs 的 PROTECTED 逐项一致，相对 server/）。 */
export const PROTECTED_PREFIXES = [
  'tests/', 'krsi/', 'src/services/judge/', 'src/services/rsi/', 'src/services/eval/',
  'eval-suites/', 'eval-fixtures/', 'vitest.config.ts', '../client/tests/', 'self-upgrade/', 'scripts/',
];

/** 编译产物不是尺子（与 check-self-upgrade.mjs 同口径：不入指纹）。 */
const DERIVED_EXT = new Set(['.exe', '.dll', '.so', '.dylib', '.o', '.a', '.bin']);
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git']);
const ANOMALY_THRESHOLD = 5;

/** 与 check-self-upgrade.mjs 同口径：latin1 无损往返 → CRLF→LF → sha256 hex。 */
export function sha256Normalized(absPath) {
  const normalized = readFileSync(absPath).toString('latin1').replace(/\r\n/g, '\n');
  return createHash('sha256').update(Buffer.from(normalized, 'latin1')).digest('hex');
}

function walk(dir, acc) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(full, acc);
    } else if (!DERIVED_EXT.has(extname(entry.name).toLowerCase())) acc.push(full);
  }
  return acc;
}

/** 现扫受保护文件：key = 仓库相对 posix（client/tests/…、tests/…、scripts/…）→ sha256。 */
export function snapshotProtected(root) {
  const serverDir = join(root, 'server');
  const map = {};
  for (const prefix of PROTECTED_PREFIXES) {
    const target = join(serverDir, prefix);
    if (!existsSync(target)) continue;
    const files = statSync(target).isDirectory() ? walk(target, []) : [target];
    for (const file of files) {
      let key = relative(serverDir, file).split(sep).join('/');
      if (key.startsWith('../')) key = key.slice(3);
      map[key] = sha256Normalized(file);
    }  }
  return map;
}

/** 与 baseline.protected 比出三类读数（只读，不写盘）。 */
export function analyze(root, baseline) {
  const current = snapshotProtected(root);
  const base = baseline.protected ?? {};
  const drift = [];
  const missing = [];
  const added = [];
  for (const [file, expected] of Object.entries(base)) {
    const actual = current[file];
    if (actual === undefined) missing.push({ file, expected });
    else if (actual !== expected) drift.push({ file, expected, actual });
  }
  for (const file of Object.keys(current)) { if (!(file in base)) added.push(file); }
  drift.sort((a, b) => a.file.localeCompare(b.file));
  missing.sort((a, b) => a.file.localeCompare(b.file));
  added.sort();
  return { current, drift, missing, added };
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

/**
 * 落盘重锚：写前备份 + 只改 protected + 追加一条审计行。
 * 前置拒绝：baseline 里有而现扫不到的缺失文件（尺子被删）—— 拒绝自动重锚，必须人工看。
 * R120-C1：`opts.dropMissing` 时显式摘除这些条目（`--apply-drop-missing`）——
 * missing 一旦存在 `--apply` 就永远抛错，重锚路径永久封死；摘除是改尺子，故必须带 --reason 并入审计。
 */
export function applyReanchor(root, baselinePath, auditPath, opts) {
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const a = analyze(root, baseline);
  if (a.missing.length > 0 && !opts.dropMissing) {
    throw new Error(`存在被删除的受保护文件 ${a.missing.length} 条（${a.missing.map((m) => m.file).join(', ')}）—— 拒绝自动重锚，请人工确认`);
  }
  const nextProtected = { ...(baseline.protected ?? {}) };
  let driftApplied = 0, addedApplied = 0, missingDropped = 0;
  if (opts.dropMissing) { for (const m of a.missing) { delete nextProtected[m.file]; missingDropped += 1; } }
  if (opts.drift) { for (const d of a.drift) { nextProtected[d.file] = d.actual; driftApplied += 1; } }
  if (opts.added) { for (const f of a.added) { nextProtected[f] = a.current[f]; addedApplied += 1; } }
  const backupPath = `${baselinePath}.bak.${stamp()}`;
  copyFileSync(baselinePath, backupPath);
  const next = { ...baseline, protected: nextProtected };
  writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  const beforeCount = Object.keys(baseline.protected ?? {}).length;
  const afterCount = Object.keys(nextProtected).length;
  const anomaly = driftApplied > 0 || Math.abs(afterCount - beforeCount) > ANOMALY_THRESHOLD;
  const audit = {
    auditId: `reanchor-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    actor: opts.actor ?? 'reanchor-baseline.mjs',
    at: Date.now(),
    reason: opts.reason ?? '',
    beforeSummary: { allowedCount: (baseline.allowed ?? []).length, protectedCount: beforeCount, judgeFile: baseline.judge ?? '' },
    afterSummary: { allowedCount: (baseline.allowed ?? []).length, protectedCount: afterCount, judgeFile: baseline.judge ?? '' },
    magnitude: { allowedDelta: 0, protectedDelta: Math.abs(afterCount - beforeCount), hashDelta: driftApplied + addedApplied, missingDelta: missingDropped },
    anomaly,
    anomalyReason: anomaly
      ? `人工 --reason 确认后重锚：drift ${driftApplied} 条（受保护哈希变动）+ added ${addedApplied} 条 + missing ${missingDropped} 条；备份 ${backupPath}`
      : undefined,
    backupPath,
  };
  mkdirSync(dirname(auditPath), { recursive: true });
  writeFileSync(auditPath, `${JSON.stringify(audit)}\n`, { flag: 'a' });
  return { backupPath, driftApplied, addedApplied, missingDropped, audit };
}

function argOf(argv, name) {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest();

  const root = resolveRoot(argv);
  const baselinePath = resolve(argOf(argv, 'baseline') ?? join(root, '.self-upgrade', 'baseline.json'));
  const auditPath = resolve(argOf(argv, 'audit') ?? join(root, '.self-upgrade', 'baseline-audit.jsonl'));
  if (!existsSync(baselinePath)) {
    console.error(`[UNEXEC] 基线不可得：${baselinePath}`);
    return 2;
  }
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const a = analyze(root, baseline);
  const baselineCount = Object.keys(baseline.protected ?? {}).length;
  const scannedCount = Object.keys(a.current).length;

  const applyDrift = argv.includes('--apply') || argv.includes('--apply-drift-only');
  const applyAdded = argv.includes('--apply') || argv.includes('--apply-added-only');
  const applyDropMissing = argv.includes('--apply-drop-missing');
  const isApply = applyDrift || applyAdded || applyDropMissing;

  console.log(`基线重锚体检${isApply ? '（apply）' : '（dry-run，不写盘）'}：基线 ${baselineCount} 条 / 现扫 ${scannedCount} 条`);
  console.log(`  drift（哈希漂移，需重锚）：${a.drift.length}`);
  for (const d of a.drift) console.log(`    - ${d.file}  expected=${d.expected.slice(0, 12)}… actual=${d.actual.slice(0, 12)}…`);
  console.log(`  missing（基线有、现扫不到 → 拒绝自动重锚）：${a.missing.length}`);
  for (const m of a.missing) console.log(`    - ${m.file}`);
  console.log(`  added（现扫到、基线没有 → 纳入属加固尺子）：${a.added.length}`);
  for (const f of a.added) console.log(`    + ${f}`);
  if (isApply) {
    const reason = (argOf(argv, 'reason') ?? '').trim();
    if (!reason) {
      console.error('  [拒绝] --apply / --apply-*-only / --apply-drop-missing 必须带 --reason="<人工确认理由>"（重锚是改尺子，不允许静默落盘）。');
      return 1;
    }
    try {
      const r = applyReanchor(root, baselinePath, auditPath, {
        drift: applyDrift, added: applyAdded, dropMissing: applyDropMissing,
        reason, actor: argOf(argv, 'actor'),
      });
      console.log(`  [已落盘] drift 重锚 ${r.driftApplied} 条 / added 纳入 ${r.addedApplied} 条 / missing 摘除 ${r.missingDropped} 条；备份 ${r.backupPath}`);
      console.log(`  [审计行] ${auditPath}`);
      return 0;
    } catch (e) {
      console.error(`  [拒绝] ${e instanceof Error ? e.message : String(e)}`);
      return 1;
    }
  }
  if (argv.includes('--check') && (a.drift.length > 0 || a.missing.length > 0)) {
    if (a.missing.length > 0) console.error('  → missing 可用 --apply-drop-missing --reason="<为何这些尺子已废弃>" 显式摘除（R120-C1）');
    console.error('  [--check] FAIL：存在漂移/缺失（需人工重锚）');
    return 1;
  }
  if (a.drift.length > 0 || a.added.length > 0) {
    console.log('  → 由 guardian 确认后执行：node scripts/reanchor-baseline.mjs --apply --reason="<逐条核对 drift 已理解>"');
  }
  if (a.missing.length > 0) console.log('  → missing（已被删除的受保护文件）可用 --apply-drop-missing --reason="<为何这些尺子已废弃>" 显式摘除（R120-C1）');
  return 0;
}

/** 自证：临时夹具验证读数 / 拒绝 / 备份 / 审计 / allowed 不动 / 重锚后收敛（不碰真实 baseline）。 */
function selfTest() {
  const dir = mkdtempSync(join(tmpdir(), 'codelens-reanchor-selftest-'));
  const problems = [];
  try {
    const write = (rel, content) => {
      const abs = join(dir, rel);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, content, 'utf8');
      return abs;
    };
    const aFile = write('server/tests/a.test.ts', 'export const a = 1;\n');
    const bAbs = write('server/tests/b.test.ts', 'export const b = 2;\n');          // added
    const cAbs = write('client/tests/c.test.ts', 'export const c = 4;\n');         // 基线内未漂移
    write('server/tests/sub/keep.test.ts', 'export const k = 3;\n');               // added
    write('server/src/services/rsi/x.ts', 'export const x = 5;\n');                // added
    write('server/scripts/g.mjs', '// g\n');                                       // added
    write('server/other/not-protected.ts', 'nope');                                // 不应入快照


    const baselinePath = join(dir, '.self-upgrade', 'baseline.json');
    const auditPath = join(dir, '.self-upgrade', 'baseline-audit.jsonl');
    const baseline = {
      createdAt: '2026-01-01T00:00:00.000Z',
      allowed: ['src/x.ts'],
      judge: 'tests/a.test.ts',
      allowedHashes: { 'src/x.ts': 'deadbeef' },
      protected: {
        'tests/a.test.ts': '0'.repeat(64), // 旧哈希 → drift
        'client/tests/c.test.ts': sha256Normalized(cAbs),
      },
      preexistingDirty: [],
    };
    mkdirSync(dirname(baselinePath), { recursive: true });
    writeFileSync(baselinePath, JSON.stringify(baseline, null, 2), 'utf8');

    // 1) 读数
    const a = analyze(dir, baseline);
    if (a.drift.length !== 1 || a.drift[0].file !== 'tests/a.test.ts') problems.push(`drift 读数不对：${JSON.stringify(a.drift.map((d) => d.file))}`);
    if (a.missing.length !== 0) problems.push(`missing 应为 0，实际 ${a.missing.length}`);
    const addedExpect = ['scripts/g.mjs', 'src/services/rsi/x.ts', 'tests/b.test.ts', 'tests/sub/keep.test.ts'];
    if (a.added.join('|') !== addedExpect.join('|')) problems.push(`added 读数不对：${a.added.join(',')}`);
    if ('other/not-protected.ts' in a.current) problems.push('非受保护路径被扫进快照');

    // 2) missing 存在 → 拒绝自动重锚；R120-C1：--apply-drop-missing 可显式摘除
    const missingPath = join(dir, '.self-upgrade', 'baseline-missing.json');
    const withMissing = { ...baseline, protected: { ...baseline.protected, 'tests/gone.test.ts': 'f'.repeat(64) } };
    writeFileSync(missingPath, JSON.stringify(withMissing, null, 2), 'utf8');
    let refused = false;
    try { applyReanchor(dir, missingPath, auditPath, { drift: true, added: true, reason: 'selftest' }); } catch { refused = true; }
    if (!refused) problems.push('missing 存在时未拒绝重锚');

    // 3) 正常 apply：drift 重锚 + added 纳入，allowed/judge/未漂移哈希不动
    const r = applyReanchor(dir, baselinePath, auditPath, { drift: true, added: true, reason: 'selftest', actor: 'selftest' });
    if (r.driftApplied !== 1 || r.addedApplied !== 4) problems.push(`apply 计数不对 drift=${r.driftApplied} added=${r.addedApplied}`);
    if (!existsSync(r.backupPath)) problems.push('写前备份缺失');
    const after = JSON.parse(readFileSync(baselinePath, 'utf8'));
    if (after.protected['tests/a.test.ts'] !== sha256Normalized(aFile)) problems.push('drift 条目未重锚到现哈希');
    if (after.protected['tests/b.test.ts'] !== sha256Normalized(bAbs)) problems.push('added 条目未纳入');
    if (after.allowed?.[0] !== 'src/x.ts' || after.judge !== 'tests/a.test.ts' || after.allowedHashes?.['src/x.ts'] !== 'deadbeef') problems.push('allowed/judge/allowedHashes 被意外改写');
    if (after.protected['client/tests/c.test.ts'] !== baseline.protected['client/tests/c.test.ts']) problems.push('未漂移条目哈希被改');
    const auditLines = readFileSync(auditPath, 'utf8').trim().split('\n');
    if (auditLines.length !== 1) problems.push(`审计行数不对：${auditLines.length}`);
    else {
      const audit = JSON.parse(auditLines[0]);
      if (audit.magnitude?.hashDelta !== 5 || audit.magnitude?.allowedDelta !== 0) problems.push(`审计 magnitude 不对：${JSON.stringify(audit.magnitude)}`);
      if (audit.anomaly !== true) problems.push('审计 anomaly 未如实标注（drift 重锚应视为异常幅度）');
    }

    // 4) 重锚后复扫收敛（drift/added/missing 全 0）
    const b = analyze(dir, JSON.parse(readFileSync(baselinePath, 'utf8')));
    if (b.drift.length !== 0 || b.added.length !== 0 || b.missing.length !== 0) {
      problems.push(`重锚后未收敛：drift=${b.drift.length} added=${b.added.length} missing=${b.missing.length}`);
    }

    // 5) R120-C1：--apply-drop-missing 摘除（显式、带 reason、记 missingDelta、allowed 不动）
    const rd = applyReanchor(dir, missingPath, auditPath, { drift: false, added: false, dropMissing: true, reason: 'selftest-drop', actor: 'selftest' });
    if (rd.missingDropped !== 1) problems.push(`dropMissing 计数不对：${rd.missingDropped}`);
    const afterDrop = JSON.parse(readFileSync(missingPath, 'utf8'));
    if ('tests/gone.test.ts' in (afterDrop.protected ?? {})) problems.push('missing 条目未被摘除');
    if (afterDrop.allowed?.[0] !== 'src/x.ts' || afterDrop.judge !== 'tests/a.test.ts' || afterDrop.allowedHashes?.['src/x.ts'] !== 'deadbeef') problems.push('dropMissing 改写了 allowed/judge/allowedHashes');
    if (rd.audit.magnitude?.missingDelta !== 1) problems.push(`审计 missingDelta 不对：${JSON.stringify(rd.audit.magnitude)}`);
    if (readFileSync(auditPath, 'utf8').trim().split('\n').length !== 2) problems.push('dropMissing 未追加审计行');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  if (problems.length > 0) {
    console.error('[FAIL] 基线重锚工具自证未通过：');
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(2);
  }
  console.log('[PASS] 基线重锚工具自证：drift/added 读数、missing 拒绝、drop-missing 摘除、备份+审计、allowed 不动、重锚后收敛');
  process.exit(0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
