/**
 * RSI 状态管理：eval-state 快照、同步、会话状态
 *
 * 从 seed-agent-loop.ts 拆分而来，集中管理状态相关逻辑。
 */

import { restoreEvalState, snapshotEvalState, latestLedgerGeneration, SERVER_ROOT } from '../lib/eval-state.js';
import { runEvalBattery } from '../../src/services/eval/runner.js';
import { pickTaskByScore } from '../../src/services/eval/task-picker.js';
import { runVitest } from './executor.js';
import { CODE_TASKS, SELF_TASKS, BEHAVIOR_TASKS } from './config';
import type { EvalMeasurement, EvalHistoryEntry, SessionState, TaskPick, TaskMode } from './types.js';
import path from 'node:path';
import { readdirSync, existsSync, mkdirSync, unlinkSync, renameSync, copyFileSync } from 'node:fs';

const ROOT = SERVER_ROOT;

/**
 * 只复制缺失的文件，不覆盖已有文件（保护已修好的实现）。
 */
function copyMissingFiles(fromDir: string, toDir: string): number {
  let copied = 0;
  for (const entry of readdirSync(fromDir, { withFileTypes: true })) {
    const from = path.join(fromDir, entry.name);
    const to = path.join(toDir, entry.name);
    if (entry.isDirectory()) {
      mkdirSync(to, { recursive: true });
      copied += copyMissingFiles(from, to);
    } else if (!existsSync(to)) {
      mkdirSync(path.dirname(to), { recursive: true });
      copyFileSync(from, to);
      copied += 1;
    }
  }
  return copied;
}

/**
 * 同步评测夹具：只补缺失，不覆盖。
 */
export function syncEvalFixtures(): void {
  const src = path.join(ROOT, 'eval-fixtures');
  if (!existsSync(src)) return;
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const copied = copyMissingFiles(
      path.join(src, entry.name),
      path.join(ROOT, 'workspace', 'eval', entry.name),
    );
    if (copied > 0) console.log(`  ↩ 恢复评测实现：${entry.name}（${copied} 个文件）`);
  }
}

/**
 * 初始化会话状态
 */
export function initSessionState(): SessionState {
  return {
    sessionId: null,
    feedback: '',
    attempted: new Set<string>(),
    evalHistory: [],
    evalBaseline: null,
    starts: [],
    streamNoise: { requests: 0, timeouts: 0, totalMs: 0, maxMs: 0 },
  };
}

/**
 * 代码修复/自选模式的初始化：恢复快照 + 同步夹具
 */
export function initCodeModeState(state: SessionState): void {
  const restored = restoreEvalState(ROOT);
  if (restored.restored) {
    console.log(`  ↩ 续接上一代实现：eval-state/（${restored.copied} 个文件，${restored.status}）`);
  } else if (restored.status === 'corrupt') {
    console.error(`  ❌ 快照不一致，已拒绝 restore：${restored.detail}`);
  } else {
    console.log(`  · 无快照可续接（${restored.status}）：${restored.detail}`);
  }
  syncEvalFixtures();
}

/**
 * 扩题模式的初始化：只同步夹具
 */
export function initProposeModeState(): void {
  syncEvalFixtures();
}

/**
 * 自改进模式的基线验收
 */
export function runInitialSelfTest(state: SessionState): void {
  const initial = readdirSync(path.join(ROOT, 'tests'))
    .filter((f) => f.startsWith('tools-') && f.endsWith('.test.ts'))
    .map((f) => `tests/${f}`);
  const check = runVitest(initial);
  if (!check.ok) {
    console.log(`\n⚠ 开跑前基线验收：${initial.length} 个测试文件存在失败，第 1 轮直接进入修复`);
    state.feedback = check.summary;
  } else {
    console.log(`\n✅ 开跑前基线验收：${initial.length} 个测试文件全绿`);
  }
}

/**
 * 选择代码修复任务（按分数选题）
 */
export function pickCodeTask(
  state: SessionState,
  battery: { passed: number; total: number; suites: Array<{ id: string; score: number }> },
): TaskPick | null {
  const picked = pickTaskByScore(CODE_TASKS, battery.suites, state.attempted);
  if (picked) {
    state.attempted.add(picked.id);
    console.log(`🎯 选题：${picked.why}｜电池 ${battery.passed}/${battery.total}`);
    return picked;
  }
  console.log('⚠ 无法按分数选题（评分表为空或任务文本与套件对不上），退回固定轮转');
  return null;
}

/**
 * 构建本轮任务（处理 feedback 红灯情况）
 */
export function buildRoundTask(
  baseTask: string,
  state: SessionState,
  mode: TaskMode,
): string {
  // 有红灯时，本轮唯一任务就是修测试
  if (state.feedback) {
    if (mode === 'depth') {
      return `本轮唯一目标：修好上一轮失败的行为断言文件（见下方失败摘要里的 tests/behavior-*.test.ts），让它跑绿。
要求：只用 vitest；直接调用 tool.handler(...) 并断言真实返回值；不要断言 name/wireName 充数；
不要读 dist / node_modules；不要修改 src/。

${state.feedback}`;
    }
    return `本轮唯一目标：新建 tests/tools-selftest.test.ts，用一次通过的测试覆盖全部 10 个内置工具。
要求：
1) 只用 vitest 的 describe/it/expect，不要用 node:test / node:assert；
2) 用 fs.write、operation=create（不要 overwrite）；
3) 断言必须与工具真实返回结构一致 —— 先读对应工具源码确认字段名，宁可少断言也不要写错；
4) 每个工具至少一个 it()；文件读写类用 os.tmpdir() 下的临时目录；
5) 写完立刻回答"已创建 tests/tools-selftest.test.ts"。
禁止修改 src/，禁止覆盖任何已有文件。

${state.feedback}`;
  }
  return baseTask;
}

/**
 * 执行代际真实测量（代码修复/自选模式）
 */
export function measureGeneration(
  state: SessionState,
  round: number,
): EvalMeasurement {
  const measured = runEvalBattery(path.join(ROOT, 'workspace'), { includeHidden: true });
  state.evalHistory.push({ round, ...measured });
  const prevScore = state.evalHistory.length > 1
    ? state.evalHistory[state.evalHistory.length - 2]!.score
    : (state.evalBaseline?.score ?? 0);
  const delta = measured.score - prevScore;
  console.log(
    `  📊 g${round} 真实通过率：${measured.passed}/${measured.total} = ${measured.score.toFixed(3)}` +
      `（${delta >= 0 ? '+' : ''}${delta.toFixed(3)}）`,
  );
  // 落盘快照
  const saved = snapshotEvalState(round, measured, ROOT);
  if (saved) {
    console.log(
      `  💾 快照已保存：eval-state/（g${saved.generation}，${saved.fileCount} 个文件，` +
        `treeHash=${saved.treeHash.slice(0, 12)}，savedAt=${saved.savedAt}）`,
    );
  } else {
    console.warn('  ⚠ 未落快照：workspace/eval 不存在');
  }
  return measured;
}

/**
 * 执行自动验收（自改进模式）
 */
export function runAutoAcceptance(
  state: SessionState,
  mode: TaskMode,
): void {
  const allTests = readdirSync(path.join(ROOT, 'tests'));
  const selfTest = 'tests/tools-selftest.test.ts';
  const testFiles = [
    ...(existsSync(path.join(ROOT, selfTest)) ? [selfTest] : []),
    ...allTests.filter((f) => f.startsWith('behavior-') && f.endsWith('.test.ts')).map((f) => `tests/${f}`),
  ];
  if (testFiles.length === 0) {
    testFiles.push(
      ...allTests.filter((f) => f.startsWith('tools-') && f.endsWith('.test.ts')).map((f) => `tests/${f}`),
    );
  }
  const check = runVitest(testFiles);
  if (check.ok) {
    console.log(`  ✅ 自动验收：${testFiles.length} 个文件全部通过（${testFiles.join(', ')}）`);
    state.feedback = '';
    // 整合测试绿了以后，归档旧测试
    if (existsSync(path.join(ROOT, selfTest))) {
      const archive = path.join('/tmp', 'legacy-agent-tests');
      mkdirSync(archive, { recursive: true });
      for (const f of allTests) {
        if (f.startsWith('tools-') && f.endsWith('.test.ts') && f !== 'tools-selftest.test.ts') {
          try {
            renameSync(path.join(ROOT, 'tests', f), path.join(archive, f));
            console.log(`  📦 归档旧测试：${f} → /tmp/legacy-agent-tests/`);
          } catch { /* ignore */ }
        }
      }
    }
  } else {
    console.log(`  ❌ 自动验收：测试失败 → 已回灌到下一轮`);
    let note = '';
    if (mode === 'depth') {
      const failed = [...new Set(check.summary.match(/tests\/behavior-[\w.-]+\.test\.ts/g) ?? [])];
      for (const rel of failed) {
        try {
          unlinkSync(path.join(ROOT, rel));
          note += `（${rel} 已被清空，请用 operation=create 以同名重新创建）\n`;
        } catch { /* ignore */ }
      }
    }
    state.feedback = `【上一轮自动验收失败】你上一轮写的测试跑不过。失败摘要：\n${check.summary}\n${note}`;
  }
}