// 集中装配 plan 依赖，现由 runtime.ts 装配调用并注入 app.ts；保留本导出供既有外部引用兼容
import type { Db } from './repositories/db.js';
import { SessionRepository } from './repositories/session.repository.js';
import { PlanRepository } from './repositories/plan.repository.js';
import { PlanService } from './services/plan/plan.service.js';
import { PlanController } from './controllers/plan.controller.js';

export function createPlanController(db: Db): PlanController {
  const sessionRepo = new SessionRepository(db);
  const planRepo = new PlanRepository(db);
  const planService = new PlanService(planRepo);
  return new PlanController(sessionRepo, planService);
}
