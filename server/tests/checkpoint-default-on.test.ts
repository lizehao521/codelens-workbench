/** 判据（B′ · v2.79.0）：工作区快照「默认开 + 失败可见 + 保留策略取配置」。
 *
 * 缺口现场（2026-12-24 评审）：
 *  - 仓库里 CheckpointService / workspace_checkpoints / 回滚端点 / capture-after 回填全都在，
 *    只是 `CHECKPOINT_ENABLED` 默认空 = 关 → README:195 写「未设计写前自动备份」，
 *    而 MANUAL:71 写「`CHECKPOINT_ENABLED=true` 时 overwrite 前落快照，可回滚」——同一仓库两个口径。
 *  - 捕获失败只 `console.warn`，界面上没有任何「本轮回滚点缺失」的痕迹（安全网静默失效）。
 * 本判据不新建表、不新建端点，只钉这三条契约。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { envSchema } from '../src/config/env.js';
import { parseBool } from '../src/config/env-agent-slice.js';
import { CHECKPOINT_AFTER_CAPTURE_FAILED, CHECKPOINT_CAPTURE_FAILED, reportCheckpointFailure } from '../src/services/agent/checkpoint-notice.js';
import { resolveRetentionLimits } from '../src/services/tx/checkpoint-retention.js';

const SRC = (rel: string) => readFileSync(path.join(process.cwd(), rel), 'utf8');
/** `buildConfig` 未导出（env.ts 私有），因此按生产同一解析函数复算：checkpointEnabled = parseBool(env.CHECKPOINT_ENABLED)。 */
const checkpointEnabled = (input: Record<string, string>) => parseBool(envSchema.parse(input).CHECKPOINT_ENABLED);

describe('B′ 工作区快照默认开', () => {
  it('env 缺省 → checkpointEnabled = true（安全网默认存在）', () => {
    expect(checkpointEnabled({})).toBe(true);
  });

  it('显式空串 / 0 / false 仍可关闭（运维有开关，不是写死）', () => {
    for (const raw of ['', '0', 'false']) {
      expect(checkpointEnabled({ CHECKPOINT_ENABLED: raw })).toBe(false);
    }
  });

  it('保留策略仍从配置取值：缺省 20 run / 200MB，0 = 不限', () => {
    const config = envSchema.parse({});
    expect([config.CHECKPOINT_MAX_RUNS, config.CHECKPOINT_RETENTION_MB]).toEqual([20, 200]);
    expect(resolveRetentionLimits(config.CHECKPOINT_MAX_RUNS, config.CHECKPOINT_RETENTION_MB))
      .toEqual({ maxRuns: 20, maxBytes: 200 * 1024 * 1024 });
    expect(resolveRetentionLimits(0, 0)).toEqual({ maxRuns: Infinity, maxBytes: Infinity });
  });

  it('runtime 把保留策略真的传给 CheckpointService（否则配置是死配置）', () => {
    const src = SRC('src/runtime.ts');
    expect(src).toContain('retentionMaxRuns: config.checkpointMaxRuns');
    expect(src).toContain('retentionMaxMb: config.checkpointRetentionMb');
  });
});

describe('B′ 快照失败可见（进 errors/degraded，不静默）', () => {
  const sinkOf = () => {
    const records: Array<{ code: string; kind: string; message: string; at: number }> = [];
    return {
      records,
      error(_runId: string, record: { code: string; kind: string; message: string; at: number }) {
        records.push(record);
      },
    };
  };

  it('写前捕获失败 → CHECKPOINT_CAPTURE_FAILED / degraded，写明回滚点缺失', () => {
    const sink = sinkOf();
    reportCheckpointFailure(sink, 'run-1', 'before', new Error('ENOSPC'), 1_700_000_000_000);
    expect(sink.records).toEqual([
      { code: CHECKPOINT_CAPTURE_FAILED, kind: 'degraded', message: '写前快照捕获失败（本轮回滚点缺失）：ENOSPC', at: 1_700_000_000_000 },
    ]);
  });

  it('写后差异失败 → CHECKPOINT_AFTER_CAPTURE_FAILED；非 Error 也能记（不吞成 undefined）', () => {
    const sink = sinkOf();
    reportCheckpointFailure(sink, 'run-1', 'after', 'boom', 1);
    expect(sink.records[0]).toEqual({
      code: CHECKPOINT_AFTER_CAPTURE_FAILED,
      kind: 'degraded',
      message: '写后差异捕获失败（本轮 diff 为空）：boom',
      at: 1,
    });
  });

  it('记账本身抛错/缺 sink 都不得把主流程带崩', () => {
    expect(() => reportCheckpointFailure(undefined, 'r', 'before', new Error('x'))).not.toThrow();
    const thrower = { error() { throw new Error('db down'); } };
    expect(() => reportCheckpointFailure(thrower, 'r', 'before', new Error('x'))).not.toThrow();
  });

  it('静态：agent-loop 两处 catch 都接了可见化（只接一处等于半条命）', () => {
    // R148-T3-C3（attribution=human）：executeToolRound 实现体迁至 agent-loop-tool-round.ts，判据跟随实现体。
    const src = SRC('src/services/agent/agent-loop.service.ts');
    const roundSrc = SRC('src/services/agent/agent-loop-tool-round.ts');
    expect(roundSrc).toContain("reportCheckpointFailure(host.deps.runState, runId, 'before', err)");
    expect(roundSrc).toContain("reportCheckpointFailure(host.deps.runState, runId, 'after', err)");
    expect(src).toContain("from './agent-loop-tool-round.js'");
  });
});
