/**
 * tool.forge —— 让 Agent 在**任务作用域内**造一个自己的工具，并用完回收。
 *
 * 设计对齐 notes/强化Agent.txt §6 工具纪律的 6 步：
 *   1 触发    —— 允许造，但必须在 why_not_existing 里写明「现有工具为何不够」
 *   2 生成    —— 只允许组合既有内置工具（宏），不允许写可执行代码（避免任意代码执行）
 *   3 进沙箱  —— 定义只能落在 tmp/tools/<sessionId>/<name>.json，任务结束即回收
 *   4 使用    —— 每次调用记 tool_used / tool_failed
 *   5 回收    —— recycle 必须回答「沉淀三问」，答不出就不许删
 *   6 回归核心 —— 三问答案被合成为一条 lesson 事件，供 Judge 的配对闸核验
 *
 * 为什么是「宏」而不是生成代码：
 *   · 生成本项目没有代码执行沙箱，跑模型生成的 JS 等于把主机交出去；
 *   · 宏的组合面已经覆盖「把多次调用固化成一次」这个真实需求；
 *   · 宏的每一步都是既有工具，审计口径与主链路完全一致。
 */
import type { ToolDefinition, ToolOutcome } from '../../types/tool.js';
import { NAME_RE, OPERATIONS } from './tool-forge-spec.js';
import {
  invalidNameOutcome,
  invalidOperationOutcome,
  loadForgeSpec,
  runForgeCreate,
  runForgeRecycle,
  runForgeUse,
} from './tool-forge-ops.js';

// 规格校验 / 沉淀三问 / 变量替换已抽到 tool-forge-spec.ts（行数棘轮 + C19 消 B 侧复杂度）；
// re-export 保持既有 import 面不变：tests 直接 import validateForgeSpec / composeLesson。
export { validateForgeSpec, validateReferences, composeLesson } from './tool-forge-spec.js';
export type { ForgeSpec, ForgeStep, ForgeReference, ForgeValidation } from './tool-forge-spec.js';

export const toolForgeTool: ToolDefinition = {
  name: 'tool.forge',
  wireName: 'tool_forge',
  displayName: '造/用/回收动态工具',
  category: 'compute',
  description:
    '在任务作用域内创建并使用一个「宏工具」，用完必须回收。operation：' +
    'create（需要 name/description/why_not_existing/steps，steps 只能组合既有读算工具）/ ' +
    'use（执行已创建的工具，可传 input 替换 {{input}}）/ ' +
    'recycle（删除工具，必须用 answers 回答沉淀三问：category/to_pi/no_tool_next）。' +
    '工具只活在 tmp/tools/<sessionId>/ 下，任务结束必须回收；只删不沉淀会被判据塔判为违纪。',
  inputSchema: {
    type: 'object',
    properties: {
      operation: { type: 'string', enum: [...OPERATIONS], description: '操作类型，必填' },
      name: { type: 'string', description: '工具名（小写字母开头，3-32 位）', maxLength: 32 },
      description: { type: 'string', description: 'create：这个工具做什么', maxLength: 300 },
      why_not_existing: { type: 'string', description: 'create：现有工具为何不够用', maxLength: 500 },
      steps: {
        type: 'array',
        description: 'create：步骤数组 [{tool, args}]，tool 取既有工具的 wireName',
      },
      references: {
        type: 'array',
        description: 'create：外部依据 [{title, url}]，来自 web.search 的结果；先查再造就填这里',
      },
      input: { type: 'string', description: 'use：传给宏的输入，替换步骤里的 {{input}}', maxLength: 4000 },
      answers: {
        type: 'object',
        description: 'recycle：沉淀三问 {category, to_pi, no_tool_next, promote}；promote=true 会把定义晋升到会话能力库，下一代可直接复用',
      },
    },
    required: ['operation', 'name'],
    additionalProperties: false,
  },
  timeoutMs: 20000,
  risk: 'medium',
  approvalMode: 'soft',
  source: 'builtin',
  idempotent: false,
  maxResultChars: 4000,
  enabled: () => true,

  handler: async (args, ctx): Promise<ToolOutcome> => {
    const operation = String(args.operation ?? '');
    if (!OPERATIONS.includes(operation as (typeof OPERATIONS)[number])) return invalidOperationOutcome();

    // ── create ────────────────────────────────────────────────────────────
    if (operation === 'create') return runForgeCreate(args, ctx);

    const name = String(args.name ?? '').trim();
    if (!NAME_RE.test(name)) return invalidNameOutcome();
    const loaded = await loadForgeSpec(ctx, name);
    if (!loaded.ok) return loaded.outcome;

    // ── use ───────────────────────────────────────────────────────────────
    if (operation === 'use') return runForgeUse(args, ctx, name, loaded.spec, loaded.fromLibrary);
    // ── recycle ───────────────────────────────────────────────────────────
    return runForgeRecycle(args, ctx, name, loaded.spec);
  },
};
