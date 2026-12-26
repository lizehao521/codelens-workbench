/**
 * ModelSyncService 的响应解析纯函数（轮 65 · C9 拆出）。
 *
 * 背景：`model-sync.service.ts` 的 `fetchOnce` 曾是 95 行 / 圈复杂度 23 / 深度 4 的
 * 单体（cross-review X2L 热点），且服务文件只剩 3 行余量（670/673 行棘轮）。把
 * 「上游响应 → ModelSourceSchema」的纯解析搬到这里：服务文件只留编排，本模块零 I/O。
 *
 * 语义不变式：
 *   - native 模式先按 ModelSourceSchema 解析、失败再自动探测 OpenAI 兼容列表（向后兼容）；
 *   - openai 模式显式按 /v1/models 列表解析；
 *   - 两者都失败 → `parseSourcePayload` 返回 null 或带 issues 的失败结果（由调用方报错）。
 */

import { ModelSourceSchema } from '../../validators/model-source.schema.js';

export type SourceFormat = 'native' | 'openai' | undefined;

export type SourceParseResult = ReturnType<typeof ModelSourceSchema.safeParse>;

/**
 * 适配 OpenAI 兼容的 /v1/models 响应（{ object:'list', data:[{ id }] }）为 ModelSourceSchema。
 * 同时兼容 OpenRouter 等仅返回 { data: [...] } 无 object 字段的格式。
 * 这样常见的中继/网关（仅暴露 /v1/models）也能直接作为上游模型源。
 * 返回 null 表示不是该格式，交由主流程按校验错误上报。
 */
export function normalizeOpenAiModels(raw: unknown, sourceUrl: string): unknown | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { object?: unknown; data?: unknown[] };
  // 兼容两种格式：标准 OpenAI (object: 'list') 和 OpenRouter (无 object 字段，但有 data 数组)
  const isOpenAiFormat = obj.object === 'list' && Array.isArray(obj.data);
  const isOpenRouterFormat = obj.object === undefined && Array.isArray(obj.data);
  if (!isOpenAiFormat && !isOpenRouterFormat) return null;

  const data = obj.data as Array<{ id?: unknown; name?: unknown; deprecated?: unknown }>;
  const models = data
    .filter(
      (m): m is { id: string; name?: string; deprecated?: boolean } =>
        !!m && typeof m === 'object' && typeof m.id === 'string',
    )
    .map((m) => ({
      id: m.id,
      name: m.name ?? m.id,
      deprecated: m.deprecated === true,
    }));
  if (models.length === 0) return null;

  // baseUrl = 上游 URL 的 origin + 去掉末级路径（/v1/models → /v1）
  let baseUrl = '';
  try {
    const u = new URL(sourceUrl);
    const p = u.pathname.endsWith('/') ? u.pathname.slice(0, -1) : u.pathname;
    const idx = p.lastIndexOf('/');
    u.pathname = idx > 0 ? p.slice(0, idx) : '/';
    u.search = '';
    u.hash = '';
    baseUrl = u.toString();
  } catch {
    return null;
  }
  if (!baseUrl) return null;

  return {
    providers: [
      {
        id: 'openai-compatible',
        name: 'OpenAI 兼容上游',
        baseUrl,
        defaultModel: models[0]?.id ?? '',
        models,
      },
    ],
  };
}

/** 按 format 解析上游响应（openai 显式列表 / native 先 schema 再探测 OpenAI 列表）。 */
export function parseSourcePayload(raw: unknown, sourceUrl: string, format: SourceFormat): SourceParseResult | null {
  if (format === 'openai') {
    // 显式 OpenAI 兼容模式：直接按 /v1/models 列表解析
    const adapted = normalizeOpenAiModels(raw, sourceUrl);
    return adapted ? ModelSourceSchema.safeParse(adapted) : null;
  }
  // 默认 native：先按 ModelSourceSchema 解析，失败再自动探测 OpenAI 列表（向后兼容）
  const parsed = ModelSourceSchema.safeParse(raw);
  if (parsed.success) return parsed;
  const adapted = normalizeOpenAiModels(raw, sourceUrl);
  return adapted ? ModelSourceSchema.safeParse(adapted) : parsed;
}

/** 校验失败时的 detail 文本（issues 拼接；两边都不是则给格式说明）。 */
export function describeParseFailure(parsed: SourceParseResult | null): string {
  if (parsed && !parsed.success) {
    return parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  }
  return '上游响应既不是 ModelSourceSchema，也不是 OpenAI 兼容的 /v1/models 列表';
}
