/**
 * RSI 探针实现
 *
 * 从 seed-agent-loop.ts 拆分而来，集中管理测量探针逻辑。
 */

import { postStreamWithRetry, clearHistory, clearForgeScope, getBaseArgs, getSessionId } from './executor.js';
import { PROBE_SAMPLES, MEASURE_PROBE, FORGE_PROBE, CODE_PROBE, PROPOSE_TASK } from './config';
import type { SessionState } from './types.js';

/**
 * 执行测量探针采样
 *
 * @param state 会话状态
 * @param mode 任务模式
 * @param sessionId 会话 ID
 * @returns 成功采样数
 */
export async function runProbeSamples(
  state: SessionState,
  mode: 'demo' | 'self' | 'depth' | 'forge' | 'code' | 'auto',
  sessionId: string | null,
): Promise<number> {
  const probeStart = Date.now();
  let okSamples = 0;

  for (let s = 1; s <= PROBE_SAMPLES; s++) {
    // 每次采样都从空上下文开始
    if (sessionId) clearHistory(sessionId);
    // 造工具族每次采样都要先清掉作用域里的残留定义
    if (mode === 'forge' && sessionId) clearForgeScope(sessionId);

    const isLast = s === PROBE_SAMPLES;
    let probeTask: string;

    if (mode === 'forge') {
      probeTask = FORGE_PROBE;
    } else if (mode === 'code' || mode === 'auto') {
      probeTask = CODE_PROBE;
    } else {
      probeTask = MEASURE_PROBE;
    }

    try {
      await postStreamWithRetry({
        ...getBaseArgs(),
        message: probeTask,
        // 前 N-1 次只采样（rsiMeasure=false，不进对账），最后一次才落代
        rsiMeasure: isLast,
        rsiMeasureSamples: isLast ? Math.max(1, okSamples + 1) : 1,
        ...(sessionId ? { sessionId } : {}),
      });
      okSamples += 1;
      console.log(`  🔬 采样 ${s}/${PROBE_SAMPLES} ${((Date.now() - probeStart) / 1000).toFixed(1)}s`);
    } catch (e: any) {
      console.error(`  ❌ 采样 ${s}/${PROBE_SAMPLES} 失败: ${e?.message ?? e}`);
    }
  }

  return okSamples;
}

/**
 * 执行扩题轮
 *
 * @param sessionId 会话 ID
 * @returns 会话 ID
 */
export async function runProposeRounds(sessionId: string | null): Promise<string | null> {
  // OOM 修复：maxTokens 2048，减少单轮上下文；maxIterations 10
  for (let round = 1; round <= 2; round += 1) {
    console.log(`▶ 扩题第 ${round}/2 轮：检索 + 提案（服务端做变异验证）…`);
    const baseArgs = getBaseArgs();
    console.log(`  [DEBUG] baseArgs:`, JSON.stringify({...baseArgs, apiKey: '***'}));
    console.log(`  [DEBUG] PROPOSE_TASK length:`, PROPOSE_TASK.length);
    const sse = await postStreamWithRetry({
      ...baseArgs,
      maxTokens: 2048,
      maxIterations: 10,
      message: PROPOSE_TASK,
      rsiMeasure: false,
      ...(sessionId ? { sessionId } : {}),
    });
    console.log(`  [DEBUG] SSE response length:`, sse.length);
    const sid = getSessionId(sse);
    console.log(`  ✅ 第 ${round} 轮完成 session=${sid}`);
    sessionId = sid ?? sessionId;
  }
  return sessionId;
}