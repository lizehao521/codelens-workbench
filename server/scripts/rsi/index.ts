/**
 * RSI 种子 Agent 循环入口
 *
 * 薄包装，导出 main() 函数，CLI 参数解析、调度、汇总报告。
 * 原 seed-agent-loop.ts 重构拆分而来。
 */

import { parseArgs } from './cli-args.js';
import { getTasks, getModeLabel } from './task-selector.js';
import { initSessionState, initCodeModeState, initProposeModeState, runInitialSelfTest, pickCodeTask, buildRoundTask, measureGeneration, runAutoAcceptance } from './state.js';
import { runProbeSamples, runProposeRounds } from './probes.js';
import { postStreamWithRetry, getSessionId, clearHistory, markGeneration, enableHeadlessWrites, getBaseArgs, getWriteScope } from './executor.js';
import { runEvalBattery } from '../../src/services/eval/runner.js';
import { printSummary } from './summary.js';
import type { SessionState, TaskMode } from './types.js';

/**
 * 主入口
 */
export async function main(): Promise<void> {
  console.log('[DEBUG] main() called');
  const { target, mode, sessionId: initialSessionId, onlyIdx } = parseArgs();
  const tasks = getTasks(mode, onlyIdx);
  const modeLabel = getModeLabel(mode);

  console.log(`\n═══ RSI 自迭代闭环：目标 ${target} 轮（${modeLabel}）═══\n`);
  console.log('[DEBUG] After parseArgs, mode:', mode);

  // 初始化状态
  const state = initSessionState();
  let sessionId = initialSessionId;

  // 模式特定初始化
  if (mode === 'code' || mode === 'auto') {
    initCodeModeState(state);
  } else if (mode === 'propose') {
    initProposeModeState();
  }
  if (mode === 'self' || mode === 'depth') {
    runInitialSelfTest(state);
  }

  // 代码修复/自选模式的基线测量
  if (mode === 'code' || mode === 'auto') {
    state.evalBaseline = runEvalBattery(path.join(ROOT, 'workspace'), { includeHidden: true });
    console.log(`  📊 g0 基线：${state.evalBaseline.passed}/${state.evalBaseline.total} = ${state.evalBaseline.score.toFixed(3)}\n`);
  }

  // 扩题模式：单独处理，不产生代际读数
  if (mode === 'propose') {
    sessionId = await runProposeRounds(sessionId);
    await printProposeSummary(sessionId);
    return;
  }

  // 开启无头写入（自改进/代码修复/自选模式）
  if (mode === 'self' || mode === 'depth' || mode === 'code' || mode === 'auto') {
    await enableHeadlessWrites();
  }

  // 主循环
  for (let i = 0; i < target; i++) {
    let baseTask = tasks[i % tasks.length]!;

    // 代码修复族按当前分数选题
    if ((mode === 'code' || mode === 'auto') && !state.feedback) {
      const battery = runEvalBattery(path.join(ROOT, 'workspace'), { includeHidden: true });
      const picked = pickCodeTask(state, battery);
      if (picked) {
        baseTask = picked.task;
      }
    }

    const task = buildRoundTask(baseTask, state, mode);
    const start = Date.now();
    state.starts.push(start);

    console.log(`\n── ROUND ${i + 1}/${target} ──`);
    console.log(`▶ ${task.slice(0, 80)}…`);

    // 代际边界
    if (mode === 'forge' && sessionId) markGeneration(sessionId);

    // ① 干活轮：只学习，不计入 RSI 测量
    let sse: string;
    try {
      sse = await postStreamWithRetry({
        ...getBaseArgs(),
        message: task,
        rsiMeasure: false,
        ...(getWriteScope(mode) ? { writeScope: getWriteScope(mode) } : {}),
        ...(sessionId ? { sessionId } : {}),
      });
    } catch (e: any) {
      console.error(`  ❌ 干活轮失败: ${e?.message ?? e}`);
      continue;
    }
    if (!sessionId) sessionId = getSessionId(sse);
    if (!sessionId) {
      console.error(`  ❌ 干活轮没有返回 sessionId：本轮没有产生任何 Agent 工作。响应片段：${sse.replace(/\s+/g, ' ').slice(0, 200)}`);
    }
    console.log(`  ${sessionId ? '✅' : '⚠️'} 干活轮 ${((Date.now() - start) / 1000).toFixed(1)}s  session=${sessionId}`);

    // ② 测量轮：固定探针 × N
    await runProbeSamples(state, mode, sessionId);

    // 等 JudgeService + RsiBridge 跑完
    await new Promise((r) => setTimeout(r, 6000));

    // 本代真实读数
    if (mode === 'code' || mode === 'auto') {
      measureGeneration(state, i + 1);
    }

    // 自动验收
    if (mode === 'self' || mode === 'depth') {
      runAutoAcceptance(state, mode);
    }

    // 隔离测量上下文
    if (sessionId) clearHistory(sessionId);
  }

  // 打印汇总
  await printSummary(sessionId, state);
}

import path from 'node:path';
import { SERVER_ROOT } from '../lib/eval-state.js';
import { readdirSync, readFileSync, existsSync } from 'node:fs';

const ROOT = SERVER_ROOT;

/**
 * 扩题模式汇总
 */
async function printProposeSummary(sessionId: string | null): Promise<void> {
  const suiteDir = path.join(ROOT, 'eval-suites');
  const promoted = existsSync(suiteDir)
    ? readdirSync(suiteDir).filter((f) => f.endsWith('.json'))
    : [];
  console.log(`\n【已晋升套件】${promoted.length} 个：${promoted.join(', ') || '（无）'}`);

  const propDir = path.join(ROOT, 'data', 'eval-proposals');
  if (existsSync(propDir)) {
    for (const f of readdirSync(propDir).filter((x) => x.endsWith('.json'))) {
      try {
        const p = JSON.parse(readFileSync(path.join(propDir, f), 'utf8'));
        const failed = (p.validation?.checks ?? []).filter((c: { ok: boolean }) => !c.ok);
        console.log(
          `  · ${p.id}: ${p.validation?.accepted ? '通过' : '未通过'}` +
            (failed.length ? `（${failed.map((c: { name: string }) => c.name).join('、')}）` : ''),
        );
      } catch {
        /* ignore */
      }
    }
  }
}

// 允许直接运行
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error('FATAL:', e); process.exit(1); });
}