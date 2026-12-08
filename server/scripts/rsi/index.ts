/**
 * RSI 种子 Agent 循环入口
 *
 * 薄包装，导出 main() 函数，CLI 参数解析、调度、汇总报告。
 * 原 seed-agent-loop.ts 重构拆分而来。
 */

import { parseArgs } from './cli-args.js';
import { getTasks, getModeLabel } from './task-selector.js';
import { initSessionState, initCodeModeState, initProposeModeState, runInitialSelfTest, pickCodeTask, buildRoundTask, measureGeneration, runAutoAcceptance, runAcceptanceWithRollback } from './state.js';
import { runProbeSamples, runProposeRounds } from './probes.js';
import { postStreamWithRetry, getSessionId, clearHistory, markGeneration, enableHeadlessWrites, getBaseArgs, getWriteScope } from './executor.js';
import { runEvalBattery } from '../../src/services/eval/runner.js';
import { printSummary } from './summary.js';
import { SERVER_ROOT } from '../lib/eval-state.js';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import type { SessionState, TaskMode } from './types.js';

const ROOT = SERVER_ROOT;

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

    // 验收 + 自动回滚硬闸（所有自进化模式）
    if (mode === 'code' || mode === 'auto' || mode === 'self' || mode === 'depth') {
      const accepted = runAcceptanceWithRollback(state, i + 1, sessionId);
      if (!accepted) {
        console.log(`  ⏭ 第 ${i + 1} 代已回滚，跳过后续步骤进入下一轮`);
        // 清理会话历史，准备下一轮
        if (sessionId) clearHistory(sessionId);
        continue;
      }
      // 验收通过：打 git tag 标记本代基线 (格式: rsi-gen-{generation}-{sessionId})
      try {
        const sessionSuffix = sessionId ? `-${sessionId.slice(0, 8)}` : '';
        const tagName = `rsi-gen-${i + 1}${sessionSuffix}`;
        execFileSync('git', ['tag', '-f', tagName], {
          cwd: ROOT,
          encoding: 'utf8',
          timeout: 10_000,
          stdio: 'pipe',
        });
        console.log(`  🏷 已打标签：${tagName}`);
      } catch (e) {
        console.warn(`  ⚠ 打标签失败（继续）: ${(e as Error).message}`);
      }
    }

    // 自动验收（自改进模式的额外行为：清理反馈、归档旧测试）
    if (mode === 'self' || mode === 'depth') {
      runAutoAcceptance(state, mode);
    }

    // 隔离测量上下文
    if (sessionId) clearHistory(sessionId);
  }

  // 打印汇总
  await printSummary(sessionId, state);
}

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