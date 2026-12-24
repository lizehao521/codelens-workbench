#!/usr/bin/env node
/**
 * 变异探针：把实现改坏，判据必须变红。
 *
 * 为什么需要它：`judge-audit.mjs` 只统计「反向断言占比」，证明不了判据有判别力；
 * 一条 `expect(...).toBe(true)` 配一条 `expect(...).toBe(false)` 也能刷到 50%。
 * 这里做的是最原始也最可信的检查：改坏源码 → 跑判据 → 期望非零退出。
 *
 * 约束：
 *   - 只接受「源串在文件里恰好出现 hits 次」的变异，避免误改多处；
 *   - 目标文件必须 git clean，跑完在 finally 里按字节还原并校验 sha256；
 *     `--dirty` 显式放行脏文件（人工注入器的固化），仍然先备份字节、跑完还原并核对 sha256。
 *   - 判据文件必须存在，否则「非零退出」可能只是路径写错，不是判别力；
 *   - 超时 180s；任何异常都先还原再退出，不把工作区留在改坏状态。
 *
 * 用法：
 *   node scripts/mutation-probe.mjs            # 全跑
 *   node scripts/mutation-probe.mjs --dry      # 只校验源串/脏净/判据存在，不改盘
 *   node scripts/mutation-probe.mjs --only=id  # 只跑一个变异体
 *   node scripts/mutation-probe.mjs --dirty    # 仅本地显式 + 当前任务 allowed；CI/MUTATION_AUTO 会拒绝
 *   node scripts/mutation-probe.mjs --junit=path/to/report.xml  # 输出 JUnit XML
 * 退出码：0 全部被杀 / 1 有存活变异体或未达阈值 / 2 环境或还原失败
 */

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MUTATIONS } from './lib/mutations.mjs';
import { allowedForTask, evaluateDirtyPolicy, isAutomatedFlow } from './lib/mutation-dirty-gate.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? '').slice(`--${k}=`.length) || undefined;
const DRY = process.argv.includes('--dry');
/** 允许脏文件：只在显式 --dirty 时生效，仍然字节备份 + finally 还原 + sha256 对账。 */
const DIRTY = process.argv.includes('--dirty');
const ONLY = arg('only');
const JUNIT_OUT = arg('junit');
const MIN_SCORE = Number(arg('min-score') ?? 80);
const MIN_KILLED = Number(arg('min-killed') ?? 90);

/** 变异得分阈值：可通过 --min-score/--min-killed 覆盖 */
const MUTATION_SCORE_THRESHOLD = MIN_SCORE; // percent
const KILLED_RATIO_THRESHOLD = MIN_KILLED; // percent

/**
 * 无 git 时明确 UNEXEC：变异探针依赖 git clean 前置，缺 git 不是「全部 PASS」。
 * --dirty 是显式放行脏文件的本地通道，可以绕过该前置；其余情况直接停机。
 */
const gitAvailable = spawnSync('git', ['--version'], { cwd: ROOT, encoding: 'utf8', shell: true }).status === 0;
if (!gitAvailable && !DIRTY) {
  console.error('[UNEXEC] git 不可用：变异探针需要 git clean 前置；修复 PATH 或显式 --dirty');
  process.exit(2);
}

/** 三个根：靶子可以在 server/、client/，也可以在仓库根（尺子侧脚本）。 */
const baseOf = (name) => (name === 'repo' ? ROOT : join(ROOT, name));
/** git 的路径一律相对仓库根，否则脏净检查永远查的是不存在的路径。 */
const repoRelOf = (fileRoot, file) => (fileRoot === 'repo' ? file : `${fileRoot}/${file}`);

function gitClean(repoRel) {
  const r = spawnSync('git', ['status', '--porcelain', '--', repoRel], {
    cwd: ROOT,
    encoding: 'utf8',
    shell: true,
  });
  return r.status === 0 && r.stdout.trim() === '';
}

const selected = ONLY ? MUTATIONS.filter((m) => m.id === ONLY) : MUTATIONS;
if (ONLY && selected.length === 0) {
  console.error(`[ERR] --only=${ONLY} 没有匹配的变异体`);
  process.exit(2);
}

let failed = 0;
let envError = false;
let ran = 0;
const coveredTasks = new Set();
const junitCases = [];

for (const m of selected) {
  const pkg = m.pkg ?? 'server';
  const fileRoot = m.fileRoot ?? pkg;
  const abs = join(baseOf(fileRoot), m.file);
  const repoRel = repoRelOf(fileRoot, m.file);
  const judgeAbs = join(baseOf(pkg), m.test);
  const tag = `${m.id}${pkg === 'server' ? '' : ` [${pkg}]`}`;

  if (!existsSync(abs)) {
    console.error(`[ERR] ${tag}: 靶子不存在 ${repoRel}`);
    envError = true;
    junitCases.push({ name: tag, classname: 'mutation', failure: '靶子不存在', time: 0 });
    continue;
  }
  if (!existsSync(judgeAbs)) {
    console.error(`[ERR] ${tag}: 判据不存在 ${pkg}/${m.test} —— 非零退出会被误读成「变异体被杀」`);
    envError = true;
    junitCases.push({ name: tag, classname: 'mutation', failure: '判据不存在', time: 0 });
    continue;
  }
  if (!gitClean(repoRel)) {
    const policy = evaluateDirtyPolicy({
      requested: DIRTY,
      automated: isAutomatedFlow(),
      target: repoRel,
      allowed: allowedForTask(m.task, pkg, fileRoot, ROOT),
    });
    if (!policy.allow) {
      console.error(`[SKIP] ${tag}: ${policy.reason}`);
      envError = true;
      junitCases.push({ name: tag, classname: 'mutation', skipped: true, time: 0 });
      continue;
    }
    console.warn(`[DIRTY] ${tag}: ${policy.reason}（字节备份 + 还原 + sha256 对账）`);
  }

  const original = readFileSync(abs);
  const before = sha(original);
  const text = original.toString('utf8');
  const hits = text.split(m.from).length - 1;
  const expectedHits = m.hits ?? 1;
  if (hits !== expectedHits) {
    console.error(`[ERR] ${tag}: 源串出现 ${hits} 次（要求恰好 ${expectedHits} 次），拒绝执行`);
    envError = true;
    junitCases.push({ name: tag, classname: 'mutation', failure: `源串出现 ${hits} 次，要求 ${expectedHits}`, time: 0 });
    continue;
  }

  if (DRY) {
    console.log(`[OK] ${tag} → ${repoRel}（源串唯一，判据在位，工作区干净）`);
    coveredTasks.add(m.task);
    junitCases.push({ name: tag, classname: 'mutation', time: 0 });
    continue;
  }

  const mutated = text.split(m.from).join(m.to);
  let result;
  let restoreOk = true;
  const startTime = Date.now();
  try {
    writeFileSync(abs, mutated, 'utf8');
    result = spawnSync(`npx vitest run ${m.test} --reporter=dot`, {
      cwd: baseOf(pkg),
      encoding: 'utf8',
      timeout: 180_000,
      shell: true,
    });
  } finally {
    writeFileSync(abs, original);
    if (sha(readFileSync(abs)) !== before) {
      console.error(`[ERR] ${tag}: 还原校验失败（sha256 不一致），请立即 git checkout -- ${repoRel}`);
      envError = true;
      restoreOk = false;
    }
  }
  const elapsed = (Date.now() - startTime) / 1000;
  if (!restoreOk) {
    junitCases.push({ name: tag, classname: 'mutation', failure: '还原校验失败', time: elapsed });
    continue;
  }

  ran += 1;
  coveredTasks.add(m.task);
  const timedOut = result.error?.code === 'ETIMEDOUT';
  if (timedOut) {
    // 超时不是「被杀」：判据可能根本没跑完，把它算成判别力就是自欺。
    console.error(`[ERR] ${tag}: 判据超时，结果不可信`);
    envError = true;
    junitCases.push({ name: tag, classname: 'mutation', failure: '判据超时', time: elapsed });
    continue;
  }
  if (result.status !== 0) {
    console.log(`[KILLED] ${tag} — ${m.why}`);
    junitCases.push({ name: tag, classname: 'mutation', time: elapsed });
  } else {
    console.error(`[SURVIVED] ${tag} — 判据仍绿：${pkg}/${m.test}（${m.why}）`);
    failed += 1;
    junitCases.push({ name: tag, classname: 'mutation', failure: `变异体存活：${m.why}`, time: elapsed });
  }
}

// 覆盖率按「题」去重，不按变异体个数：同一道题挂两个变异体不等于覆盖了两道题。
let taskTotal = null;
try {
  const doc = JSON.parse(readFileSync(join(ROOT, 'server', 'self-upgrade', 'tasks.json'), 'utf8'));
  taskTotal = Array.isArray(doc.tasks) ? doc.tasks.length : null;
} catch {
  console.error('[WARN] 读不到 tasks.json，覆盖率分母 UNEXEC');
}
const realTasks = [...coveredTasks].filter((t) => t !== '_infra');
if (taskTotal !== null) {
  console.log(`逐题变异覆盖：${realTasks.length}/${taskTotal} 题（另有基础设施变异 ${coveredTasks.has('_infra') ? 2 : 0} 个）`);
}

// 计算变异得分（R9-C4）：mutationScore 与 killedRatio 是同一个读数（killed / ran）。
// 旧写法把同一个除法抄了两行 —— 看起来像两个独立指标，实际两个阈值门的是同一
// 比例（默认 --min-score=80 恒被 --min-killed=90 蕴含，等于一个死旋钮）。
// 只算一次，阈值并列检查，报错文案写清是同一读数。
const killed = ran - failed;
const killedRatio = ran > 0 ? Math.round((killed / ran) * 100) : 100;
const mutationScore = killedRatio;

console.log(`变异探针统计：运行 ${ran}，被杀 ${killed}，存活 ${failed}，变异得分 ${mutationScore}%，杀灭率 ${killedRatio}%`);

// 阈值检查：两个门限对同一比例取更严者（min-score 只有在设得比 min-killed 更严时才起作用）
const ratioPass = killedRatio >= MUTATION_SCORE_THRESHOLD && killedRatio >= KILLED_RATIO_THRESHOLD;
if (!ratioPass) {
  console.error(
    `[FAIL] 未达阈值：变异得分/杀灭率（同一读数）${killedRatio}% 低于 min-score=${MUTATION_SCORE_THRESHOLD}% 或 min-killed=${KILLED_RATIO_THRESHOLD}%`,
  );
  envError = true;
}

// 输出 JUnit XML
if (JUNIT_OUT) {
  const junitXml = generateJUnitXml(junitCases, ran, failed, mutationScore, killedRatio);
  writeFileSync(JUNIT_OUT, junitXml, 'utf8');
  console.log(`[JUnit] 报告已写入 ${JUNIT_OUT}`);
}

if (envError) process.exit(2);
if (DRY) {
  console.log(`变异探针 --dry：${selected.length} 个变异体前置全部就绪（未改盘）`);
  process.exit(0);
}
if (failed > 0) {
  console.error(`变异探针：${failed}/${ran} 个变异体存活`);
  process.exit(1);
}
console.log(`变异探针：${ran}/${ran} 个变异体全部被杀死`);

function generateJUnitXml(cases, total, failures, mutationScore, killedRatio) {
  const timestamp = new Date().toISOString();
  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
  xml += `<testsuite name="mutation-probe" tests="${total}" failures="${failures}" timestamp="${timestamp}" hostname="ci" time="${cases.reduce((sum, c) => sum + c.time, 0).toFixed(3)}">\n`;
  xml += `  <properties>\n`;
  xml += `    <property name="mutation_score" value="${mutationScore}"/>\n`;
  xml += `    <property name="killed_ratio" value="${killedRatio}"/>\n`;
  xml += `    <property name="threshold_score" value="${MUTATION_SCORE_THRESHOLD}"/>\n`;
  xml += `    <property name="threshold_ratio" value="${KILLED_RATIO_THRESHOLD}"/>\n`;
  xml += `  </properties>\n`;

  for (const c of cases) {
    xml += `  <testcase name="${escapeXml(c.name)}" classname="${escapeXml(c.classname)}" time="${c.time.toFixed(3)}">\n`;
    if (c.skipped) {
      xml += `    <skipped/>\n`;
    } else if (c.failure) {
      xml += `    <failure message="${escapeXml(c.failure)}">${escapeXml(c.failure)}</failure>\n`;
    }
    xml += `  </testcase>\n`;
  }
  xml += `</testsuite>\n`;
  return xml;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}