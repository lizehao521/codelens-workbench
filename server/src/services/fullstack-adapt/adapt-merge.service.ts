/**
 * fullstack-adapt 组件适配合并服务。
 *
 * 确认生命周期管理（30 分钟超时）+ 原子写入（写前快照→写入→校验→失败恢复）+ 回滚。
 * - merge：查找待确认适配方案 → 超时判定 → 写前快照 → 原子写入多文件（UTF-8）
 *   → 读回校验（内容 + sha256）→ 失败恢复 → 状态流转。
 * - rollback：复用 CheckpointService.restore 恢复合并前状态。
 * 写入目标经 resolveInSandboxAsync(forWrite=true) 校验，拒绝 .git/hooks、.git/config 执行面。
 * 状态流转：待确认 → 已合并 / 已回滚 / 已超时。
 * 原子写入：单文件要么全部写入成功，要么全部不写入（spec.md §5.3.1.3）。
 * 禁止覆盖原工程：确认前原样（spec.md §5.3.1.5）。
 */

import { access, readFile, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { resolveInSandboxAsync } from '../../tools/builtin/path-jail.js';
import { collectWriteSnapshots, restoreWriteSnapshots } from '../tools/file-batch.js';
import { CheckpointService } from '../tx/checkpoint.service.js';
import { gitExecutableSurfaceRejection } from '../../tools/builtin/fs-write.tool.js';
import type { AdaptConfig } from './config.js';
import type {
  AdaptPlan,
  MergeAdaptRequest,
  AdaptMergeResult,
  AdaptMergeStatus,
  MergeExecutionContext,
  DiffView,
  DiffEntry,
} from './types.js';
import type { AdaptRepository } from './adapt.repository.js';
import { AppError } from '../../utils/errors.js';

/** sha256 hex 摘要，用于写入完整性校验。 */
function sha256(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

/**
 * R20-C2（C-03）：**已存在**的 `.json` 目标的写前护栏（纯函数）。
 *
 * merge 的「文件内容」就是 AdaptChange.description（中文建议句；protected
 * tests/fullstack-adapt/merge-atomicity 把 .tsx 目标的这一行为钉死，属契约红线不改），
 * 而配置一致性/依赖对齐维度产出的 filePath 恰是真实工程文件 package.json /
 * tsconfig.json → 合并会把建议句写进去，直接毁掉工程配置（R19-Q7）。
 *
 * 本护栏只覆盖「目标已存在」的 .json：内容必须能 JSON.parse 且是对象/数组，否则
 * 视同校验失败（快照恢复 → 已回滚，不落盘）。两点刻意的收窄：
 *  - 不拦**新建** .json（protected e2e 钉住 adapt(client) 会建议新建 client/package.json 并合并成功）；
 *  - 不做路径一刀切（合法 JSON 照写）、不碰非 .json 目标（不误伤 protected 钉住的行为）。
 */
export function assertJsonTargetContent(filePath: string, content: string, targetExists: boolean): void {
  if (!targetExists || !filePath.toLowerCase().endsWith('.json')) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error(`写入校验失败: ${filePath} 内容不是合法 JSON（拒绝用建议句覆盖已存在的 .json 工程文件）`);
  }
  if (parsed === null || typeof parsed !== 'object') {
    throw new Error(`写入校验失败: ${filePath} 内容不是 JSON 对象/数组（拒绝覆盖已存在的 .json 工程文件）`);
  }
}

/** 目标路径是否存在（写前护栏用；读不到一律按「不存在」处理，交给 writeFile 自己报错）。 */
async function existsAt(absPath: string): Promise<boolean> {
  try {
    await access(absPath);
    return true;
  } catch {
    return false;
  }
}

export class AdaptMergeService {
  /** planId → checkpoint id（内存映射，供 rollback 复用 CheckpointService 回滚入口）。 */
  private readonly checkpoints = new Map<string, string>();

  constructor(
    private readonly repo: AdaptRepository,
    private readonly config: AdaptConfig,
    private readonly checkpointService: CheckpointService,
  ) {}

  /** 合并前置校验：方案存在 / 状态待确认 / confirm=true（抛错顺序与文案逐字保持）。 */
  private requireMergeablePlan(plan: AdaptPlan | null, request: MergeAdaptRequest): AdaptPlan {
    if (!plan) throw new AppError('NOT_FOUND', `NOT_FOUND: 适配方案不存在 ${request.adaptPlanId}`, 404);
    if (plan.status !== '待确认') {
      throw new AppError('VALIDATION_ERROR', `INVALID_STATE: 状态非待确认 ${plan.status}`, 400);
    }
    if (!request.confirm) {
      throw new AppError('VALIDATION_ERROR', 'INVALID_STATE: 须 confirm=true 方可合并', 400);
    }
    return plan;
  }

  /** 确认超时判定（confirmTimeoutMs 默认 30 分钟，spec.md §5.3.3.3）。 */
  private isConfirmationExpired(plan: AdaptPlan): boolean {
    const adaptedAt = Date.parse(plan.adaptedAt);
    return Number.isNaN(adaptedAt) || Date.now() - adaptedAt > this.config.confirmTimeoutMs;
  }

  /** 捕获 checkpoint 供 rollback 复用；未启用/失败只留痕，不影响合并。 */
  private async captureMergeCheckpoint(plan: AdaptPlan): Promise<void> {
    try {
      const cp = await this.checkpointService.capture(`merge-${plan.planId}`, { files: [plan.scope] });
      if (cp.id) this.checkpoints.set(plan.planId, cp.id);
    } catch (err) {
      // checkpoint 未启用 → rollback 走 NOT_FOUND，不影响合并（留痕不改变控制流）。
      console.debug('[adapt-merge] checkpoint 捕获跳过:', err instanceof Error ? err.message : String(err));
    }
  }

  /** 原子写入阶段：逐条路径校验 → git 执行面拒绝 → .json 护栏 → 写入。 */
  private async writeMergeEntries(entries: { path: string; content: string }[], ctx: MergeExecutionContext): Promise<void> {
    for (const entry of entries) {
      const targetJail = await resolveInSandboxAsync(ctx.sandboxRoot, entry.path, true, undefined, ctx.allowedDirs ? [...ctx.allowedDirs] : undefined);
      if (!targetJail.ok) throw new AppError('SECURITY_DENIED', `TOOL_SECURITY_DENIED: ${targetJail.message}`, 403);
      const rej = gitExecutableSurfaceRejection(targetJail.absolutePath);
      if (rej) throw new AppError('SECURITY_DENIED', `TOOL_SECURITY_DENIED: ${rej}`, 403);
      // R20-C2：已存在的 .json 目标不得被非 JSON 内容覆盖（不合法即抛 → 快照恢复 → 已回滚）。
      assertJsonTargetContent(entry.path, entry.content, await existsAt(targetJail.absolutePath));
      await writeFile(targetJail.absolutePath, entry.content, 'utf8');
    }
  }

  /** 写入完整性校验：读回比对内容与 sha256（与历史判定逐字一致）。 */
  private async verifyMergeEntries(entries: { path: string; content: string }[], ctx: MergeExecutionContext): Promise<void> {
    for (const entry of entries) {
      const targetJail = await resolveInSandboxAsync(ctx.sandboxRoot, entry.path, false, undefined, ctx.allowedDirs ? [...ctx.allowedDirs] : undefined);
      if (!targetJail.ok) throw new Error(`校验路径不可解析: ${entry.path}`);
      const written = await readFile(targetJail.absolutePath, 'utf8');
      if (written !== entry.content || sha256(written) !== sha256(entry.content)) {
        throw new Error(`校验失败: ${entry.path}`);
      }
    }
  }

  /** 失败恢复（写入/校验两处共用，消 duplicate-block）：快照恢复 → 状态已回滚 → 进度留痕 → 返回结果。 */
  private async rollbackFailedMerge(
    plan: AdaptPlan, snapshots: Awaited<ReturnType<typeof collectWriteSnapshots>>, ctx: MergeExecutionContext,
    diffView: DiffView, failure: { error: unknown; stage: '校验失败' | '写入失败' },
  ): Promise<AdaptMergeResult> {
    await restoreWriteSnapshots(snapshots);
    await this.repo.updateAdaptPlanStatus(plan.planId, '已回滚');
    const m = failure.error instanceof Error ? failure.error.message : String(failure.error);
    ctx.reportProgress('merge', `${failure.stage}已回滚: ${m}`);
    return this.toResult(plan, '已回滚', diffView);
  }

  /** 执行适配合并：原子写入多文件到原工程。 */
  async merge(request: MergeAdaptRequest, ctx: MergeExecutionContext): Promise<AdaptMergeResult> {
    ctx.reportProgress('merge', '查找适配方案');
    const plan = this.requireMergeablePlan(await this.repo.getAdaptPlan(request.adaptPlanId), request);
    if (this.isConfirmationExpired(plan)) {
      await this.repo.updateAdaptPlanStatus(plan.planId, '已超时');
      ctx.reportProgress('merge', '确认超时 CONFIRMATION_TIMEOUT');
      return this.toResult(plan, '已超时');
    }
    // 写入目标路径校验（forWrite=true）+ git 执行面拒绝
    const jail = await resolveInSandboxAsync(
      ctx.sandboxRoot,
      plan.scope,
      true,
      undefined,
      ctx.allowedDirs ? [...ctx.allowedDirs] : undefined,
    );
    if (!jail.ok) throw new AppError('SECURITY_DENIED', `TOOL_SECURITY_DENIED: ${jail.message}`, 403);
    const gitRej = gitExecutableSurfaceRejection(jail.absolutePath);
    if (gitRej) throw new AppError('SECURITY_DENIED', `TOOL_SECURITY_DENIED: ${gitRej}`, 403);
    await this.captureMergeCheckpoint(plan);
    // 写前快照（Buffer 级）
    ctx.reportProgress('merge', '写前快照');
    const snapshots = await collectWriteSnapshots(
      [{ definition: { name: 'fs.write' }, verdict: { effect: { items: [{ path: jail.absolutePath, kind: 'file' }] } } }],
      ctx.sandboxRoot,
    );
    // 构建变更视图（+/-/~）
    const diffView = this.buildDiffView(plan);
    // 原子写入多文件（UTF-8）：从 dimension_coverage 展平变更清单写入
    ctx.reportProgress('merge', '原子写入');
    const entries = this.collectWriteEntries(plan);
    try {
      await this.writeMergeEntries(entries, ctx);
    } catch (e) {
      return this.rollbackFailedMerge(plan, snapshots, ctx, diffView, { error: e, stage: '校验失败' });
    }
    // 写入完整性校验：读回比对内容与 sha256
    ctx.reportProgress('merge', '写入校验');
    try {
      await this.verifyMergeEntries(entries, ctx);
    } catch (e) {
      return this.rollbackFailedMerge(plan, snapshots, ctx, diffView, { error: e, stage: '写入失败' });
    }
    await this.repo.updateAdaptPlanStatus(plan.planId, '已合并');
    const result = this.toResult(plan, '已合并', diffView);
    await this.repo.saveMergeResult(result);
    ctx.reportProgress('merge', '合并完成');
    return { ...result, mergedAt: new Date().toISOString() };
  }

  /** 回滚：恢复到适配合并前状态，复用 CheckpointService 回滚入口。 */
  async rollback(adaptPlanId: string, ctx: MergeExecutionContext): Promise<AdaptMergeResult> {
    ctx.reportProgress('rollback', '查找适配方案');
    const plan = await this.repo.getAdaptPlan(adaptPlanId);
    if (!plan) throw new AppError('NOT_FOUND', `NOT_FOUND: 适配方案不存在 ${adaptPlanId}`, 404);
    if (plan.status !== '已合并') {
      throw new AppError('VALIDATION_ERROR', `INVALID_STATE: rollback 仅支持已合并状态 ${plan.status}`, 400);
    }
    const cpId = this.checkpoints.get(adaptPlanId);
    if (!cpId) throw new AppError('NOT_FOUND', `NOT_FOUND: 无回滚快照 ${adaptPlanId}`, 404);
    await this.checkpointService.restore(cpId, { files: [plan.scope] });
    await this.repo.updateAdaptPlanStatus(plan.planId, '已回滚');
    const result = this.toResult(plan, '已回滚');
    await this.repo.saveMergeResult(result);
    ctx.reportProgress('rollback', '回滚完成');
    return { ...result, rolledBackAt: new Date().toISOString() };
  }

  /** 从适配方案构建变更视图（+/-/~ 标注）。 */
  private buildDiffView(plan: { scope: string }): DiffView {
    const entry: DiffEntry = { path: plan.scope, mark: '~', content: '适配变更已合并' };
    return { additions: [], modifications: [entry], deletions: [] };
  }

  /** 收集写入条目（从 dimension_coverage 展平变更清单）。跳过目录路径（以 / 结尾）。 */
  private collectWriteEntries(plan: { dimensionCoverage: Record<string, unknown> }): { path: string; content: string }[] {
    const entries: { path: string; content: string }[] = [];
    const cov = plan.dimensionCoverage;
    for (const dim of Object.keys(cov)) {
      const v = cov[dim];
      if (Array.isArray(v)) {
        for (const ch of v as { filePath?: string; description?: string }[]) {
          if (ch?.filePath && !ch.filePath.endsWith('/')) {
            entries.push({ path: ch.filePath, content: ch.description ?? '' });
          }
        }
      }
    }
    return entries;
  }

  /** 从 AdaptPlan 构造 AdaptMergeResult（不含时间戳）。 */
  private toResult(plan: { planId: string; scope: string }, status: AdaptMergeStatus, diffView?: DiffView): AdaptMergeResult {
    return {
      mergeId: randomUUID(),
      planId: plan.planId,
      projectPath: plan.scope,
      changedProject: plan.scope,
      diffView: diffView ?? { additions: [], modifications: [], deletions: [] },
      changeCount: diffView ? diffView.modifications.length + diffView.additions.length + diffView.deletions.length : 0,
      mergeStatus: status,
    };
  }
}