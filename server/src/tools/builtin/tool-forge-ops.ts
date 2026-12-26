/**
 * tool.forge 的三种操作实现（create / use / recycle）+ 定义加载。
 *
 * 从 tool-forge.tool.ts 拆出（行数棘轮 slack=0 + C19 消 B 侧复杂度与长函数）：
 * 语义逐字不变；tool-forge.tool.ts 的 handler 只做 operation 分发。
 */
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type { ToolExecutionContext, ToolOutcome } from '../../types/tool.js';
import { recordForgedTool, markForgedToolUsed, markForgedToolRecycled } from '../../services/tools/forged-tool-lifecycle.js';
import { scopeDir, libraryPath, defPath, appendEvent, runPromotion, writeDefinitionFile } from './tool-forge-shared.js';
import { STEP_BY_WIRE, OPERATIONS, composeLesson, substitute, validateForgeSpec, type ForgeSpec } from './tool-forge-spec.js';

export function invalidOperationOutcome(): ToolOutcome {
  return {
    ok: false,
    summary: `operation 必须是 ${OPERATIONS.join('/')}`,
    error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'operation 非法' },
  };
}

export function invalidNameOutcome(): ToolOutcome {
  return {
    ok: false,
    summary: 'name 非法',
    error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'name 必须是小写字母开头的 3-32 位标识' },
  };
}

/** 读取工具定义：任务作用域优先；没有则查会话能力库（命中即 fromLibrary=true）。 */
export async function loadForgeSpec(
  ctx: ToolExecutionContext,
  name: string,
): Promise<{ ok: true; spec: ForgeSpec; fromLibrary: boolean } | { ok: false; outcome: ToolOutcome }> {
  const file = defPath(ctx, name);
  try {
    const spec = JSON.parse(await readFile(file, 'utf8')) as ForgeSpec;
    return { ok: true, spec, fromLibrary: false };
  } catch {
    // 任务作用域没有 → 查会话能力库。命中即「复用沉淀下来的能力」，不必重建。
    try {
      const spec = JSON.parse(await readFile(libraryPath(ctx, name), 'utf8')) as ForgeSpec;
      return { ok: true, spec, fromLibrary: true };
    } catch {
      return {
        ok: false,
        outcome: {
          ok: false,
          summary: `没有名为 ${name} 的动态工具：任务作用域与能力库里都没有（先 create，或换一个已有的名字）`,
          error: { code: 'TOOL_NOT_FOUND', kind: 'not_found', message: `工具 ${name} 不存在` },
        },
      };
    }
  }
}

/** create：校验 → 查重 → 落盘 → 记生命周期 → 审计事件。 */
export async function runForgeCreate(args: Record<string, unknown>, ctx: ToolExecutionContext): Promise<ToolOutcome> {
  const v = validateForgeSpec(args);
  if (!v.ok || !v.spec) {
    return {
      ok: false,
      summary: v.message,
      error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: v.message },
    };
  }
  const file = defPath(ctx, v.spec.name);
  try {
    await readFile(file, 'utf8');
    return {
      ok: false,
      summary: `工具 ${v.spec.name} 已存在；同名工具必须先 recycle 再重建`,
      error: { code: 'TOOL_CONFLICT', kind: 'invalid_args', message: '同名工具已存在' },
    };
  } catch (err) {
    // 不存在 = 可以创建（原实现为空 catch；C19 消 A：补可审计留痕，控制流不变）。
    console.debug('[tool-forge] 读取既有定义失败（按不存在处理）:', err instanceof Error ? err.message : String(err));
  }
  // R4-A 收口：落盘必须走 writeDefinitionFile（先判 writeScope 再 mkdir/写）。
  // 拆模块时此处曾被绕过直接 writeFile → 越界可写（security 退化）+ 该函数变死导出，两处判据同时红。
  const denied = await writeDefinitionFile(ctx, v.spec.name, v.spec);
  if (denied) return denied;
  recordForgedTool(ctx.sessionId, v.spec.name, file);
  await appendEvent(ctx, 'tool_created', {
    name: v.spec.name,
    why: v.spec.why_not_existing,
    steps: v.spec.steps.length,
    references: v.spec.references.length,
  });
  const refNote = v.spec.references.length > 0
    ? `，外部依据 ${v.spec.references.length} 条`
    : '（未提供外部依据：先用 web.search 查一下同类做法，再补充 references）';
  return {
    ok: true,
    summary: `已创建动态工具 ${v.spec.name}（${v.spec.steps.length} 步${refNote}）。下一步用 operation=use 真实调用一次。`,
    data: {
      name: v.spec.name,
      path: path.relative(ctx.sandboxRoot, file),
      steps: v.spec.steps.length,
      references: v.spec.references,
    },
  };
}

/** 单步执行 + 递归步进（步数 ≤5 由校验保证，递归深度有界）：每步依赖上一步 summary，必须串行。 */
async function runForgeSteps(p: {
  ctx: ToolExecutionContext; name: string; spec: ForgeSpec; input: string;
  index: number; prev: string; summaries: string[];
}): Promise<{ failed: ToolOutcome } | { prev: string }> {
  const step = p.spec.steps[p.index];
  if (!step) return { prev: p.prev };
  const def = STEP_BY_WIRE.get(step.tool);
  if (!def) {
    await appendEvent(p.ctx, 'tool_failed', { name: p.name, step: p.index + 1, reason: `unknown_tool:${step.tool}` });
    return { failed: {
      ok: false,
      summary: `第 ${p.index + 1} 步的工具 ${step.tool} 不可用`,
      error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: `unknown step tool ${step.tool}` },
    } };
  }
  const stepArgs = substitute(step.args, { input: p.input, prev: p.prev }) as Record<string, unknown>;
  const outcome = await def.handler(stepArgs, p.ctx);
  if (!outcome.ok) {
    await appendEvent(p.ctx, 'tool_failed', { name: p.name, step: p.index + 1, reason: outcome.error?.code ?? 'failed' });
    return { failed: {
      ok: false,
      summary: `${p.name} 第 ${p.index + 1} 步失败：${outcome.summary}`,
      error: outcome.error ?? { code: 'TOOL_STEP_FAILED', kind: 'internal', message: 'step failed' },
    } };
  }
  p.summaries.push(`第 ${p.index + 1} 步：${outcome.summary}`);
  return runForgeSteps({ ...p, index: p.index + 1, prev: outcome.summary });
}

/** use：按步骤顺序调既有工具，{{input}}/{{prev}} 逐步替换，失败即停并落审计。 */
export async function runForgeUse(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext,
  name: string,
  spec: ForgeSpec,
  fromLibrary: boolean,
): Promise<ToolOutcome> {
  const summaries: string[] = [];
  const run = await runForgeSteps({ ctx, name, spec, input: String(args.input ?? ''), index: 0, prev: '', summaries });
  if ('failed' in run) return run.failed;
  await appendEvent(ctx, 'tool_used', { name, steps: spec.steps.length, from_library: fromLibrary });
  markForgedToolUsed(ctx.sessionId, name);
  return {
    ok: true,
    summary: `${name} 执行成功（${spec.steps.length} 步${fromLibrary ? '，复用能力库' : ''}）：${run.prev}`.slice(0, 800),
    data: { name, steps: summaries, fromLibrary },
  };
}

/** recycle：沉淀三问 → 可选晋升（失败即回滚删除）→ 删除 → 审计。 */
export async function runForgeRecycle(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext,
  name: string,
  spec: ForgeSpec,
): Promise<ToolOutcome> {
  const lesson = composeLesson(name, (args.answers ?? {}) as Record<string, unknown>);
  if (!lesson.ok || !lesson.lesson) {
    return {
      ok: false,
      summary: lesson.message,
      error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: lesson.message },
    };
  }
  // 晋升：自动生成测试 -> 写入测试文件 -> 强制跑测试 -> 版本化 -> changelog -> 晋升到能力库
  const promote = args.answers && (args.answers as Record<string, unknown>).promote === true;
  let promoted = false;
  let nextVersion = '';
  const file = defPath(ctx, name);
  if (promote) {
    const result = await runPromotion(ctx, name, spec);
    if (!result.ok) {
      await rm(file, { force: true });
      return result.outcome;
    }
    promoted = result.promoted;
    nextVersion = result.nextVersion;
  }

  await rm(file, { force: true });
  await rm(file, { force: true });
  markForgedToolRecycled(ctx.sessionId, name);
  await appendEvent(ctx, 'tool_removed', { name });
  await appendEvent(ctx, 'lesson', { name, text: lesson.lesson });
  return {
    ok: true,
    summary: `已回收 ${name}${promoted ? '并晋升到能力库 v' + nextVersion + '（下一代可直接复用）' : '（未晋升：下次还得重建）'}。沉淀：${lesson.lesson}`.slice(0, 900),
    data: { name, lesson: lesson.lesson, removed: true, promoted },
  };
}
