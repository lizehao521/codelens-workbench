/**
 * 判据 · plan 模式纯逻辑（R30-C2 · 补判据：此前 0 判据）。
 *
 * 靶区：server/src/services/plan/{plan-splitter,plan-runner,plan-mode,plan-branch}.ts
 * 诊断（轮 30）：这四个模块在 server/tests 里 0 命中，plan 模式（executionMode='plan'
 * + PLAN_DAG_ENABLED）整条拆分/执行链路没有任何回归网。本文件钉住：
 *  1. splitDeliverables：多行交付物拆分成 unit-0/1…；单行不接管（返回 []）；
 *     编号/项目符号前缀剥离；标点/空白行与 <2 字符行跳过；
 *  2. runPlan：拓扑顺序执行；首个失败后其余标 skipped（不再调用 runUnit）；
 *     runUnit 抛异常折算成 failed（不冒泡）；summary 截断 300；
 *  3. runPlanMode：每 unit 触发 plan:unit running/done 阶段；单行 → units=0；
 *  4. runPlanBranch：接管返回 true；逐 unit 插入 user 消息并复用主循环；
 *     单条失败后不再继续后续 unit；不拆分时不接管（false）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/plan-mode.test.ts
 */
import { describe, expect, it, vi } from 'vitest';
import { splitDeliverables } from '../src/services/plan/plan-splitter.js';
import { runPlan } from '../src/services/plan/plan-runner.js';
import { runPlanMode } from '../src/services/plan/plan-mode.js';
import { runPlanBranch } from '../src/services/plan/plan-branch.js';
import type { TaskUnit } from '../src/services/plan/task-decomposer.js';
import type { RunLoopParams } from '../src/services/agent/agent-loop.service.js';

const u = (id: string): TaskUnit => ({ id } as unknown as TaskUnit);

describe('R30-C2 · splitDeliverables（交付物拆分）', () => {
  it('多行交付物 → unit-0/1/2，编号前缀剥离、文本 trim', () => {
    const units = splitDeliverables('1. 调研模块\n2. 编写测试\n3. 收口交付');
    expect(units).toEqual([
      { id: 'unit-0', text: '调研模块' },
      { id: 'unit-1', text: '编写测试' },
      { id: 'unit-2', text: '收口交付' },
    ]);
  });

  it('项目符号 / 括号编号前缀同样剥离（- * (1) 1、）', () => {
    const units = splitDeliverables('- 第一项任务\n* 第二项任务\n(3) 第三项任务\n4、第四项任务');
    expect(units.map((x) => x.text)).toEqual(['第一项任务', '第二项任务', '第三项任务', '第四项任务']);
  });

  it('单行消息不拆分（返回 [] → 不接管主循环）', () => {
    expect(splitDeliverables('只有一行任务，不应进入 plan 分支')).toEqual([]);
  });

  it('标点/空白行与 <2 字符行跳过：凑不够 2 个 unit 仍返回 []', () => {
    expect(splitDeliverables('-----\n***\n\n一\n真正的交付物')).toEqual([]);
    const two = splitDeliverables('第一件事项\n---\n第二件事项');
    expect(two.map((x) => x.id)).toEqual(['unit-0', 'unit-1']);
  });
});

describe('R30-C2 · runPlan（拓扑序执行器）', () => {
  it('全部成功：按顺序执行、状态 done、ok=true、failedAt=null', async () => {
    const order: string[] = [];
    const stages: string[] = [];
    const res = await runPlan(
      [u('a'), u('b')],
      async (unit) => {
        order.push(unit.id);
        return { ok: true, summary: `done-${unit.id}` };
      },
      (unit, status) => stages.push(`${unit.id}:${status}`),
    );
    expect(order).toEqual(['a', 'b']);
    expect(res.ok).toBe(true);
    expect(res.failedAt).toBeNull();
    expect(res.units.map((x) => `${x.id}:${x.status}`)).toEqual(['a:done', 'b:done']);
    expect(stages).toEqual(['a:running', 'a:done', 'b:running', 'b:done']);
  });

  it('首个失败后短路：后续 unit 标 skipped，不再调用 runUnit', async () => {
    const called: string[] = [];
    const res = await runPlan(
      [u('a'), u('b'), u('c')],
      async (unit) => {
        called.push(unit.id);
        return unit.id === 'b' ? { ok: false, summary: 'boom' } : { ok: true, summary: 'ok' };
      },
    );
    expect(called).toEqual(['a', 'b']);
    expect(res.ok).toBe(false);
    expect(res.failedAt).toBe('b');
    expect(res.units.map((x) => `${x.id}:${x.status}`)).toEqual(['a:done', 'b:failed', 'c:skipped']);
    expect(res.units[2].summary).toContain('skipped');
  });

  it('runUnit 抛异常折算成 failed（不冒泡）；summary 截断 300 字符', async () => {
    const res = await runPlan([u('a')], async () => {
      throw new Error('x'.repeat(500));
    });
    expect(res.ok).toBe(false);
    expect(res.units[0].status).toBe('failed');
    expect(res.units[0].summary).toHaveLength(300);
  });
});

describe('R30-C2 · runPlanMode（拆分 → TaskUnit → runPlan）', () => {
  it('两行交付物：逐条 runUnit 收到去掉前缀的文本；plan:unit 阶段逐条出现', async () => {
    const stages: string[] = [];
    const texts: string[] = [];
    const res = await runPlanMode(
      { message: '1. 调研模块\n2. 编写测试' },
      {
        emitStage: (stage, detail) => stages.push(`${stage}|${detail ?? ''}`),
        runUnit: async (text) => {
          texts.push(text);
          return { ok: true, summary: 'ok' };
        },
      },
    );
    expect(res).toEqual({ ok: true, units: 2 });
    expect(texts).toEqual(['调研模块', '编写测试']);
    expect(stages).toEqual([
      'plan:unit|unit-0:running',
      'plan:unit|unit-0:done',
      'plan:unit|unit-1:running',
      'plan:unit|unit-1:done',
    ]);
  });

  it('单行消息 → units=0、不调用 runUnit、不发阶段', async () => {
    const runUnit = vi.fn(async () => ({ ok: true, summary: 'ok' }));
    const emitStage = vi.fn();
    const res = await runPlanMode({ message: '单行任务' }, { emitStage, runUnit });
    expect(res).toEqual({ ok: true, units: 0 });
    expect(runUnit).not.toHaveBeenCalled();
    expect(emitStage).not.toHaveBeenCalled();
  });

  it('第二条失败 → ok=false（units 仍计入 skipped 槽位）', async () => {
    const calls: string[] = [];
    const res = await runPlanMode(
      { message: '1. 第一件事项\n2. 第二件事项\n3. 第三件事项' },
      {
        emitStage: () => undefined,
        runUnit: async (text) => {
          calls.push(text);
          return text === '第二件事项' ? { ok: false, summary: 'nope' } : { ok: true, summary: 'ok' };
        },
      },
    );
    expect(res.ok).toBe(false);
    expect(calls).toEqual(['第一件事项', '第二件事项']);
    expect(res.units).toBe(3);
  });
});

describe('R30-C2 · runPlanBranch（plan 分支接线层）', () => {
  function loopOf(message: string) {
    return {
      req: { message },
      status: { value: 'ok' as 'ok' | 'error' },
    } as unknown as RunLoopParams;
  }

  it('拆分成功 → 接管（true）：每条 unit 插一条 user 消息并复用主循环', async () => {
    const p = loopOf('1. 调研模块\n2. 编写测试');
    const inserted: string[] = [];
    const loops: Array<{ message: string; userMsgId: string }> = [];
    const handled = await runPlanBranch(p, {
      insertMessage: (text) => {
        inserted.push(text);
        return { id: `msg-${inserted.length}` };
      },
      runLoop: async (q) => {
        loops.push({ message: q.req.message, userMsgId: q.userMsg.id });
      },
      emitStage: () => undefined,
    });
    expect(handled).toBe(true);
    expect(inserted).toEqual(['调研模块', '编写测试']);
    expect(loops).toEqual([
      { message: '调研模块', userMsgId: 'msg-1' },
      { message: '编写测试', userMsgId: 'msg-2' },
    ]);
  });

  it('首条失败（status.value=error）→ 第二条不再执行（短路），仍返回接管 true', async () => {
    const p = loopOf('1. 调研模块\n2. 编写测试');
    const inserted: string[] = [];
    const handled = await runPlanBranch(p, {
      insertMessage: (text) => {
        inserted.push(text);
        return { id: `msg-${inserted.length}` };
      },
      runLoop: async () => {
        p.status.value = 'error';
      },
      emitStage: () => undefined,
    });
    expect(handled).toBe(true);
    expect(inserted).toEqual(['调研模块']);
  });

  it('单行消息不接管（false）：不插消息、不跑主循环', async () => {
    const p = loopOf('单行任务');
    const insertMessage = vi.fn(() => ({ id: 'msg-0' }));
    const runLoop = vi.fn(async () => undefined);
    const handled = await runPlanBranch(p, { insertMessage, runLoop, emitStage: () => undefined });
    expect(handled).toBe(false);
    expect(insertMessage).not.toHaveBeenCalled();
    expect(runLoop).not.toHaveBeenCalled();
  });
});
