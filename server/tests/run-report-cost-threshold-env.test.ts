/**
 * R51-C2 · `RUN_REPORT_COST_THRESHOLD` env（costTokenThreshold：代码常量 → 部署可调）。
 *
 * 背景（轮 50 H2 登记）：R50-C3 把 `costTokenThreshold` 接进 `buildRunReport` 后，
 * 默认值 `?? 8000` 仍是代码内硬常量 —— 任何部署都调不了阈值（改值必须改源码）。
 * 本文件钉死三态契约：默认 8000（与现状逐字一致）／显式覆盖／0 = 关闭；
 * 非法值（负 / 非数字 / 超大）不得伪装合法；并静态断言 runtime 唯一构造点接线。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { config, envSchema } from '../src/config/env.js';

describe('R51-C2 · RUN_REPORT_COST_THRESHOLD env（成本阈值可配置）', () => {
  it('缺省 = 8000（与 R50 的代码默认一致，零行为变化）', () => {
    expect(envSchema.parse({}).RUN_REPORT_COST_THRESHOLD).toBe(8000);
  });

  it('显式值可解析为数字（覆盖默认）', () => {
    expect(envSchema.parse({ RUN_REPORT_COST_THRESHOLD: '1234' }).RUN_REPORT_COST_THRESHOLD).toBe(1234);
  });

  it('0 = 关闭（与 costThresholdHit 的 threshold>0 语义天然对齐）', () => {
    expect(envSchema.parse({ RUN_REPORT_COST_THRESHOLD: '0' }).RUN_REPORT_COST_THRESHOLD).toBe(0);
  });

  it('负值 / 非数字 / 超大值不得伪装合法', () => {
    expect(envSchema.safeParse({ RUN_REPORT_COST_THRESHOLD: '-1' }).success).toBe(false);
    expect(envSchema.safeParse({ RUN_REPORT_COST_THRESHOLD: 'abc' }).success).toBe(false);
    expect(envSchema.safeParse({ RUN_REPORT_COST_THRESHOLD: '100000001' }).success).toBe(false);
  });

  it('buildConfig 把 env 映射进 AppConfig.runReportCostThreshold（同源）', () => {
    expect(typeof config.runReportCostThreshold).toBe('number');
    expect(config.runReportCostThreshold).toBe(envSchema.parse(process.env).RUN_REPORT_COST_THRESHOLD);
  });

  it('runtime 唯一构造点把 config.runReportCostThreshold 传给 RunStateService（静态接线断言）', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const src = readFileSync(path.join(here, '../src/runtime.ts'), 'utf8');
    expect(src).toContain('costTokenThreshold: config.runReportCostThreshold');
    expect(src).toContain('everyRun: config.runReportEvery');
  });
});
