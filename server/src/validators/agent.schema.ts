/** AgentRequest validation (spec 3.3.11). resumeFromCallId/overrideArguments serve AC-10. */

import { z } from 'zod';
import { TASK_KINDS } from '../types/contracts/agent-stream.js';
import { CHANNEL_MODES } from '../types/contracts/session.js';
import { ThinkingLevelSchema } from './contract-zod.js';

// D14：只允许 http(s)，并拒绝云元数据地址（本机/内网模型仍允许，见 BYOK 信任模型）。
const BLOCKED_METADATA_HOST = /^(169\.254\.169\.254|metadata\.google\.internal|fd00:ec2::254)$/i;

/**
 * 元数据主机的规范化：去方括号、去 FQDN 尾点、IPv4-mapped/compatible IPv6 折叠回 IPv4。
 * `new URL()` 会把 `[::ffff:169.254.169.254]` 序列化成 `[::ffff:a9fe:a9fe]`，
 * `[::169.254.169.254]` 序列化成 `[::a9fe:a9fe]`；只认 mapped 形式会漏掉后者，
 * 因此 `ffff:` 前缀必须是可选的（IPv4-compatible，已废弃但部分栈仍可路由）。
 */
function canonicalMetadataHost(hostname: string): string {
  const bare = hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  const embedded = /^::(?:ffff:)?(?:(\d{1,3}(?:\.\d{1,3}){3})|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/i.exec(bare);
  if (!embedded) return bare;
  if (embedded[1]) return embedded[1];
  const hi = Number.parseInt(embedded[2]!, 16);
  const lo = Number.parseInt(embedded[3]!, 16);
  return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
}

function isSafeCustomBaseUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    return !BLOCKED_METADATA_HOST.test(canonicalMetadataHost(url.hostname));
  } catch {
    return false;
  }
}

export const AgentRequestSchema = z.object({
  sessionId: z.string().uuid().optional(),
  provider: z.string().min(1).max(64),
  model: z.string().min(1).max(128),
  apiKey: z.string().min(1).max(512).optional(),
  // 四类任务模式（README「四类核心能力」）：经 buildSystemPrompt 注入任务段，
  // react 通道同样叠加。枚举值单一来源 = TASK_KINDS，缺省 = 自由对话。
  taskKind: z.enum(TASK_KINDS).optional(),
  /** 执行方式：plan=按计划执行，goal=以目标模式执行此计划。 */
  executionMode: z.enum(['plan', 'goal']).optional(),
  // 自定义 Provider（provider='custom'）的自带 Base URL。非 custom  provider 忽略。
  // 历史上仅 legacy chat 接口透传该字段，Agent 流接口漏掉 → resolveBaseUrl 抛
  // 「customBaseUrl is required for custom provider」（2026-10-24 修复）。
  customBaseUrl: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .refine(isSafeCustomBaseUrl, 'customBaseUrl 必须是 http(s) 且不能指向云元数据地址')
    .optional(),
  message: z.string().min(1).max(32000),
  tools: z.array(z.string().min(1).max(64)).max(64).optional(),
  channelMode: z.enum(CHANNEL_MODES).default('auto'),
  /**
   * 是否为「测量轮」。默认 true（历史行为）。
   * 置 false 时本 run 照常判决/学习，但**不**进入 RSI 跨代对账 ——
   * 用于把「Agent 干活」与「固定探针测量」分开，避免开发轮的噪声污染代际读数。
   */
  rsiMeasure: z.boolean().default(true),
  /**
   * 测量采样次数。>1 时本 run 的对账读数取「最近 N 次判决」的均值 ——
   * 单次作答的语义覆盖率有 ±0.03 级噪声，取均值才能让"严格变好"对应真实差异。
   * 只在 rsiMeasure=true 时生效。
   */
  rsiMeasureSamples: z.number().int().min(1).max(9).default(1),
  // 轮次不再作为任务停止条件。
  temperature: z.number().min(0).max(2).default(0.3),
  /** A-16：上限放开到 1,048,576——推理型模型 reasoning 可吃满 8192+，容器必须可调；默认 2048 不变。 */
  maxTokens: z.number().int().min(64).max(1_048_576).default(2048),
  /** 思考档位：0=直觉(单次生成)/1=推理(显式CoT)/2=深度(多轮自问自答)/3=专家(外部工具验证+多视角)。默认取全局 THINKING_LEVEL。 */
  thinkingLevel: ThinkingLevelSchema.optional(),
  /**
   * 修饰槽（A 刀）：由哪个模型把用户请求整理成任务书。
   * 可选且**必须成对**；缺省 = 不启用修饰（单模型直跑，零额外调用）。
   */
  refineProvider: z.string().trim().min(1).max(64).optional(),
  refineModel: z.string().trim().min(1).max(128).optional(),
  /**
   * 思考槽（C 刀）：由哪个模型负责规划/反思。
   * 可选且**必须成对**；缺省 = 跟随执行模型（不产生独立调用，零额外开销）。
   */
  reasonerProvider: z.string().trim().min(1).max(64).optional(),
  reasonerModel: z.string().trim().min(1).max(128).optional(),
  /**
   * 思考槽扩展（v1.1）：跨 Provider 时思考槽自带 Base URL 与密钥，
   * 与执行模型完全解耦。全部可选；缺省沿用 v1 行为（同 Provider 复用执行密钥）。
   * Base URL 复用 customBaseUrl 的安全判据（http(s) 且不指向云元数据地址）。
   */
  reasonerBaseUrl: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .refine(isSafeCustomBaseUrl, 'reasonerBaseUrl 必须是 http(s) 且不能指向云元数据地址')
    .optional(),
  reasonerApiKey: z.string().min(1).max(512).optional(),
  /** 写范围锁（scope lock）：本次 run 允许写的沙箱内相对路径前缀列表。缺省 = 不限制（自由对话）；一旦声明，fs.write 目标必须落在某个前缀内，否则被写闸拒绝。 */
  writeScope: z.object({ allow: z.array(z.string().min(1).max(512)).max(64) }).optional(),
  // AC-10 intervention fields: single-step retry (callId only) and run-from-step
  // (callId + overrideArguments). Both reuse the same loop — no second engine.
  resumeFromCallId: z.string().min(1).max(128).optional(),
  overrideArguments: z.record(z.string(), z.unknown()).optional(),
}).superRefine((value, ctx) => {
  // 闸门-1 的请求侧判据：槽位字段成对。只给一半意味着「想启用但配置不完整」，
  // 静默忽略会让用户以为槽位已生效——必须 400，且指出缺的是哪个字段。
  // 两个槽位独立校验：一个槽位缺字段不应掩盖另一个槽位的问题。
  const hasRefineProvider = value.refineProvider !== undefined;
  if (hasRefineProvider !== (value.refineModel !== undefined)) {
    ctx.addIssue({
      code: 'custom',
      message: 'refineProvider 与 refineModel 必须成对出现',
      path: hasRefineProvider ? ['refineModel'] : ['refineProvider'],
    });
  }
  const hasReasonerProvider = value.reasonerProvider !== undefined;
  if (hasReasonerProvider !== (value.reasonerModel !== undefined)) {
    ctx.addIssue({
      code: 'custom',
      message: 'reasonerProvider 与 reasonerModel 必须成对出现',
      path: hasReasonerProvider ? ['reasonerModel'] : ['reasonerProvider'],
    });
  }
  // v1.1 扩展三元组：apiKey / baseUrl 只能依附于已声明的槽位。
  // 单独出现 = 用户以为生效、实际被 resolveSlot 忽略（它只看 slotProvider/slotModel，
  // 见 slot-config.ts:124 的 `if (!slotProvider || !slotModel) return { mode: 'disabled' }`）。
  // 与 provider/model 的「成对」纪律同源：静默忽略比报错更贵。
  if (value.reasonerApiKey !== undefined && !hasReasonerProvider) {
    ctx.addIssue({
      code: 'custom',
      message: 'reasonerApiKey 必须与 reasonerProvider/reasonerModel 同时出现',
      path: ['reasonerApiKey'],
    });
  }
  if (value.reasonerBaseUrl !== undefined && !hasReasonerProvider) {
    ctx.addIssue({
      code: 'custom',
      message: 'reasonerBaseUrl 必须与 reasonerProvider/reasonerModel 同时出现',
      path: ['reasonerBaseUrl'],
    });
  }
});

export type AgentRequestInput = z.infer<typeof AgentRequestSchema>;
