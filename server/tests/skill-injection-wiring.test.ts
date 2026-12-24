/**
 * DEBATE-C4 · 技能注入生产接线（轮 43 剩余风险辩论 R43-B1 · 轮 44 执行）
 *
 * 诊断（轮 43 探针实测）：
 *   `AgentLoopDeps.skillLibrary?`（agent-loop.service.ts:172）由 `:616` 消费
 *   （`buildSystemPrompt(..., this.deps.skillLibrary, req.message)`），但 `runtime.ts` 的
 *   `new AgentLoopService({...})` 没有传 `skillLibrary`，而 `skillLibrary` 在 loop 之后才创建
 *   → `deps.skillLibrary` 恒 undefined；`buildSystemPrompt` 的「【相关技能…】」注入分支
 *   0 生产调用 + 0 判据；能力目录 `wired: { skills: true }` 名不副实。
 *
 * 本判据（3 例）：
 *   ① createRuntime({ skillLibraryEnabled: true }) → loop deps.skillLibrary 非 undefined（与 runtime.skillLibrary 同实例）；
 *   ② runtime.skillLibrary.list() 返回内置 5 条（seed 幂等生效）；
 *   ③ wired.skills 与实际注入一致（假绿护栏）：wired=true 时命中消息真产出「【相关技能」段；
 *      开关关 → wired 仍 true（服务已装配）但 enabled=false 且不注入。
 *
 * 行为变化声明：SKILL_LIBRARY_ENABLED 默认 'true'（env.ts:143）→ 接线后默认 run 命中即注入技能段。
 * 全量回归兜底；若既有用例因注入段变红 → 停轮上报（不擅改开关默认值 / 不改 protected 判据）。
 */
import { describe, expect, it } from 'vitest';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { buildSystemPrompt } from '../src/services/agent/system-prompt.js';
import { BUILTIN_STRATEGY_SKILLS } from '../src/services/skills/builtin-strategy-skills.js';
import type { SkillLibraryService } from '../src/services/skills/skill-library.service.js';

/** loop 的 deps 是 private readonly —— 判据只读观测它（接线是否真传）。 */
const depsOf = (runtime: Runtime): { skillLibrary?: SkillLibraryService } =>
  (runtime.loop as unknown as { deps: { skillLibrary?: SkillLibraryService } }).deps;

const skillsCapability = (runtime: Runtime) =>
  runtime.capabilityRegistry.list().capabilities.find((c) => c.id === 'skills');

describe('DEBATE-C4 · 技能注入生产接线', () => {
  it('① createRuntime(skillLibraryEnabled:true) → loop deps.skillLibrary 非 undefined（同实例）', async () => {
    const runtime = createRuntime({ dbPath: ':memory:', skillLibraryEnabled: true });
    try {
      expect(depsOf(runtime).skillLibrary).toBeDefined();
      expect(depsOf(runtime).skillLibrary).toBe(runtime.skillLibrary);
    } finally {
      await runtime.close();
    }
  });

  it('② runtime.skillLibrary.list() 返回内置 5 条（seed 幂等生效）', async () => {
    const runtime = createRuntime({ dbPath: ':memory:', skillLibraryEnabled: true });
    try {
      const names = runtime.skillLibrary.list().map((s) => s.name).sort();
      const expected = BUILTIN_STRATEGY_SKILLS.map((s) => s.name).sort();
      expect(names).toEqual(expected);
      expect(names).toHaveLength(5);
    } finally {
      await runtime.close();
    }
  });

  it('③ wired.skills 与实际注入一致（假绿护栏）：wired=true 必须真注入；开关关 → 不注入', async () => {
    const on = createRuntime({ dbPath: ':memory:', skillLibraryEnabled: true });
    try {
      const cap = skillsCapability(on);
      expect(cap?.wired).toBe(true);
      expect(cap?.enabled).toBe(true);
      // 假绿护栏：能力目录声称 wired=true，就必须能从 loop deps 真注入（不是把开关当接线）
      const injected = buildSystemPrompt(undefined, undefined, undefined, depsOf(on).skillLibrary, 'tsc');
      expect(injected).toContain('【相关技能');
      expect(injected).toContain('verify-each-step');
    } finally {
      await on.close();
    }

    const off = createRuntime({ dbPath: ':memory:', skillLibraryEnabled: false });
    try {
      const cap = skillsCapability(off);
      expect(cap?.wired).toBe(true); // 服务实例已装配（wired=true / enabled=false = 待命）
      expect(cap?.enabled).toBe(false);
      const notInjected = buildSystemPrompt(undefined, undefined, undefined, depsOf(off).skillLibrary, 'tsc');
      expect(notInjected).not.toContain('【相关技能');
    } finally {
      await off.close();
    }
  });
});
