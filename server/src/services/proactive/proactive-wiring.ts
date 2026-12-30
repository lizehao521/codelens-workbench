/**
 * 主动型（A 例行任务 + B 工作提案）装配。
 *
 * 由 runtime.ts 调用一次，产物挂在 Runtime.proactive 上：routes 用其中的 service
 * 建 controller（见 routes/proactive.routes.ts），app.ts 在主模块块里 start 调度器。
 * 装配集中在这里，是为了让 runtime.ts 的行数棘轮（ceiling 531）只增加「一行调用」。
 */

import type { Db } from '../../repositories/db.js';
import type { SessionRepository } from '../../repositories/session.repository.js';
import type { AgentLoopService } from '../agent/agent-loop.service.js';
import { RoutineRepository } from '../../repositories/routine.repository.js';
import { WorkProposalRepository } from '../../repositories/work-proposal.repository.js';
import { RoutineService } from '../routine/routine.service.js';
import { RoutineScheduler } from '../routine/routine.scheduler.js';
import { WorkProposalService, BUILTIN_SCAN_ROUTINE } from '../work/work-proposal.service.js';
import { ProactiveAgentRunner } from './proactive-runner.service.js';

export interface ProactiveServices {
  routineService: RoutineService;
  proposalService: WorkProposalService;
  /** 60s 心跳（start 由 app.ts 主模块块触发，测试环境不自动开）。 */
  scheduler: RoutineScheduler;
}

export interface ProactiveWiringDeps {
  db: Db;
  loop: AgentLoopService;
  sessions: SessionRepository;
  /** 测试注入：跳过内建「每日工作提案扫描」routine 的 seed。 */
  skipBuiltinRoutine?: boolean;
}

/** 装配主动型服务（不启动定时器）。 */
export function createProactive(deps: ProactiveWiringDeps): ProactiveServices {
  const runner = new ProactiveAgentRunner({ db: deps.db, sessions: deps.sessions, loop: deps.loop });
  const routineService = new RoutineService({
    repo: new RoutineRepository(deps.db),
    db: deps.db,
    runner,
  });
  const proposalService = new WorkProposalService({
    repo: new WorkProposalRepository(deps.db),
    db: deps.db,
    runner,
  });
  if (!deps.skipBuiltinRoutine) seedBuiltinScanRoutine(routineService);
  return {
    routineService,
    proposalService,
    scheduler: new RoutineScheduler({ service: routineService }),
  };
}

/**
 * 内建「每日工作提案扫描」routine（cron `0 9 * * *`，**enabled 默认 0**）。
 *
 * 规格要求「可选挂进 A 的 routines，不强制默认开」：所以它只是**在那里**，开关在用户手里。
 * 幂等：同标题已存在则不动（不覆盖用户改过的 cron / prompt）。
 */
export function seedBuiltinScanRoutine(routineService: RoutineService): boolean {
  const existing = routineService.list().some((r) => r.title === BUILTIN_SCAN_ROUTINE.title);
  if (existing) return false;
  try {
    routineService.create({
      title: BUILTIN_SCAN_ROUTINE.title,
      prompt: BUILTIN_SCAN_ROUTINE.prompt,
      cron: BUILTIN_SCAN_ROUTINE.cron,
      enabled: false,
    });
    return true;
  } catch (err) {
    // seed 失败不能阻断启动：用户手动建 routine 与手动「生成提案」都不依赖它。
    console.warn(`[proactive] 内建扫描 routine seed 失败：${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}
