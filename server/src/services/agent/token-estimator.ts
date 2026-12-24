/**
 * Token estimator (architecture 7.4): rough but stable estimates for the context
 * occupancy bar (AC-11) and the 75% compression trigger (AC-09). Latin text
 * averages ~4 chars/token; CJK is closer to 1 token per character.
 */

const LATIN_CHARS_PER_TOKEN = 4;
/**
 * CJK averages ~1 token per character on modern tokenizers (often more for
 * rare hanzi). The previous 1.5 chars/token under-estimated Chinese occupancy
 * by a third to a half, which systematically under-fired the 75% compaction
 * trigger (P1-3c): over-window transcripts then surfaced as an opaque upstream
 * 400 instead of a compaction. Erring high is the safe direction here.
 */
const CJK_CHARS_PER_TOKEN = 1;

export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  /**
   * CJK 字符占用的 UTF-16 码元数（BMP 1、扩展区 2）。
   * latin 必须按码元扣而不是按字符数扣：`text.length - cjk` 会把扩展区汉字的代理对
   * 另一半算成 Latin（2 码元 → 0.5 token），而扩展区汉字实际 ≈ 1 token/字 —— 低估 4×。
   */
  let cjkUnits = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    const isCjk =
      (code >= 0x2e80 && code <= 0x9fff) || // CJK 部首 / 假名 / 统一表意 / 谚文兼容等
      (code >= 0xac00 && code <= 0xd7ff) || // 谚文音节
      (code >= 0xf900 && code <= 0xfaff) || // CJK 兼容表意
      (code >= 0xff00 && code <= 0xffef) || // 全角
      (code >= 0x20000 && code <= 0x2fa1f) || // SIP：CJK 扩展 B–F + 兼容增补
      (code >= 0x30000 && code <= 0x3134f); // CIP：CJK 扩展 G
    if (isCjk) {
      cjk += 1;
      cjkUnits += ch.length;
    }
  }
  const latin = text.length - cjkUnits;
  return Math.ceil(latin / LATIN_CHARS_PER_TOKEN + cjk / CJK_CHARS_PER_TOKEN);
}

/** Estimates the prompt tokens of a message list (role + content + tool calls). */
export function estimateMessagesTokens(
  messages: Array<{ role: string; content: string; tool_calls?: unknown }>,
  /**
   * Provider tool schemas shipped with the request (P1-3c). Native function
   * calling sends them on every turn — often thousands of tokens — so excluding
   * them under-estimated the real prompt size and the occupancy ratio.
   */
  tools?: unknown,
): number {
  let total = 0;
  for (const message of messages) {
    total += 4; // per-message framing overhead
    total += estimateTextTokens(message.content);
    if (message.tool_calls) total += estimateTextTokens(JSON.stringify(message.tool_calls));
  }
  if (tools !== undefined) {
    // native 传 schema 对象（JSON 序列化）；ReAct 传已渲染的目录文本（字符串，避免二次包裹）。
    total += typeof tools === 'string' ? estimateTextTokens(tools) : estimateTextTokens(JSON.stringify(tools));
  }
  return total;
}

/**
 * Occupancy ratio against the context window, clamped to [0, 2].
 *
 * R49-C1：数值口径 = **有限非负**（把「clamped to [0, 2]」从注释变成事实）。
 * 旧实现只挡 `contextWindow <= 0` —— NaN 窗口（`NaN <= 0` 为 false）除出 **NaN**，
 * 负的 estimatedTokens 直接返回 **负数**（越出 [0,2]）。NaN 占用率是**静默 fail-open**：
 * 写闸投影 `occupancy >= 0.9` 与 75% 压缩触发对 NaN 恒 false → 该拦的写入不拦、
 * 该压的不压；硬限文案 `Math.round(occupancy * 100)` 还会打出「NaN%」。
 * 唯一保留的高位：`estimatedTokens = +Infinity` → 顶格 2（errs high，宁可多压一次）。
 */
export function occupancyRatio(estimatedTokens: number, contextWindow: number): number {
  if (!Number.isFinite(estimatedTokens)) return estimatedTokens > 0 ? 2 : 0; // +Inf → 顶格；NaN / -Inf → 0
  if (!Number.isFinite(contextWindow) || contextWindow <= 0) return 0; // 不可算（NaN / ±Inf / 0 / 负）→ 0
  return Math.min(2, Math.max(0, estimatedTokens / contextWindow));
}

/**
 * P2-5: the newest actually-billed prompt size among the rows. The char
 * heuristic above is a guess; the provider's own usage counter is ground truth
 * for the turns already served. Used as a calibration FLOOR (never estimate
 * below the last real bill) — it also absorbs the tool schemas and system
 * prompt that the heuristic can misjudge. Older rows' usage is ignored: their
 * prompts were smaller, and after a compaction they describe a view that no
 * longer exists (which would only over-estimate).
 *
 * R47-C1：数值口径 = **有限正数**（与 R46-C2 的 usage_json 读侧同口径）。
 * 旧守卫只判 `typeof === 'number' && > 0` —— 合法 JSON 的 `1e999` 解析成 Infinity
 * 照样通过 → 地板变 Infinity → occupancyRatio 恒被夹到 2 → 每轮进压缩分支
 * （一次 LLM 摘要调用）且 `estimatedTokensBefore: Infinity` 进 SSE（序列化成 null）。
 * 非有限 / 非正 / 非数字一律按「这行没给」，继续向前找。
 */
export function latestPromptUsage(rows: Array<{ usage_json?: string | null }>): number {
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const raw = rows[i]?.usage_json;
    if (!raw) continue;
    try {
      const usage = JSON.parse(raw) as { promptTokens?: unknown };
      if (typeof usage.promptTokens === 'number' && Number.isFinite(usage.promptTokens) && usage.promptTokens > 0) return usage.promptTokens;
    } catch {
      /* malformed usage row: keep scanning */
    }
  }
  return 0;
}

/**
 * 一条 assistant 消息对上下文的体积贡献：正文 + 推理 + 工具调用。
 *
 * 三者都会随历史被每一轮重发、都要付费，只算正文会让账本严重偏低。实测
 * 一条工具调用轮正文为空（只记 0–1 token），而同一条的 `reasoning_content`
 * 有 2149 字符、`tool_calls_json` 还要带完整参数 —— 这一轮的真实体积被
 * 记成了几乎为零，`sessions.total_tokens` 于是长期虚低（C2 开环的一种：
 * 字段在记账，但记的不是它该记的东西）。
 *
 * 为什么不直接用 `usage_json`（上游账单）：那是**计费口径**（含重复计费的
 * 累计 prompt），而这里要的是**体积口径**（这条消息给上下文加了多少）。
 * 两者用途不同，都留着，不能互相冒充。
 */
export function estimateAssistantTokens(
  text: string,
  reasoning?: string | null,
  toolCallsJson?: string | null,
): number {
  return (
    estimateTextTokens(text) +
    estimateTextTokens(reasoning ?? '') +
    estimateTextTokens(toolCallsJson ?? '')
  );
}
/**
 * BUGFIX2-B：上下文**硬限**。75% 是「该压缩了」的软阈值，80% 是「再不动手就要被
 * 上游 400」的硬边界。压缩自检失败（模型吐不出九段式小标题）时不再整体回退，
 * 而是先把窗口抢回来：截断超大工具输出 → 从最旧开始丢弃已总结过的工具往返。
 * 只有瘦身之后仍然越界，才允许中止**本轮**并提示拆小任务。
 */
export const CONTEXT_HARD_LIMIT = 0.8;

/** 单条工具输出超过这个体积就先头尾保留式截断（完整结果本来就在产物里）。 */
export const TOOL_OUTPUT_TRUNCATE_TOKENS = 800;

/** 硬限瘦身时可自由改写的消息形状（与 UpstreamMessage 结构兼容）。 */
export interface BudgetableMessage {
  role: string;
  content: string;
  tool_calls?: unknown;
  tool_call_id?: string;
}

/**
 * 头尾保留式截断：开头是命令与结论，结尾是错误码和统计，中间的大段日志最没用。
 * 字符窗口按「1 字符 ≈ 1 token」的保守口径换算（中文正好相等，英文只会更省），
 * 所以截断后的估算一定不超过 `maxTokens`。
 */
export function truncateTextToTokens(text: string, maxTokens: number): string {
  if (maxTokens <= 0) return '';
  const original = estimateTextTokens(text);
  if (original <= maxTokens) return text;
  const budget = Math.max(2, Math.floor(maxTokens * 0.9)); // 留出标记自身的开销
  const headChars = Math.max(1, Math.floor(budget * 0.6));
  const tailChars = Math.max(1, budget - headChars);
  const marker = `\n…[已截断：原约 ${original} token，保留首尾]…\n`;
  return `${text.slice(0, headChars)}${marker}${text.slice(-tailChars)}`;
}

export interface ContextBudgetResult<T> {
  messages: T[];
  estimatedTokens: number;
  /** 被截断的工具输出条数。 */
  truncatedOutputs: number;
  /** 被整组丢弃的工具往返（assistant tool_calls + 其结果）组数。 */
  droppedToolGroups: number;
}

/**
 * 把消息列表压到 `limitTokens` 以内，返回**新数组**，不改入参。
 * 顺序是无损 → 有损：先截断超大工具输出，再从最旧开始丢弃工具往返组。
 * 配对不变式：assistant 的 tool_calls 必须和它的 tool 结果同生共死 ——
 * 只丢其中一半会造出「有 tool_calls 没有结果」的请求，上游直接 400。
 */
export function applyContextBudget<T extends BudgetableMessage>(
  input: T[],
  limitTokens: number,
  /**
   * R36-C1：`tools` = 随请求发送的 provider tool schema（native 每轮数千 token）。
   * 此前没有这个口子 → 瘦身后重算的 estimatedTokens 把 tools 抹掉 → overBudget 恒假。
   */
  options: { keepTail?: number; truncateAt?: number; tools?: unknown } = {},
): ContextBudgetResult<T> {
  const keepTail = Math.max(0, options.keepTail ?? 8);
  const truncateAt = Math.max(1, options.truncateAt ?? TOOL_OUTPUT_TRUNCATE_TOKENS);
  let truncatedOutputs = 0;

  // 阶段 1：截断超大工具输出。最近 keepTail 条原样保留 —— 下一轮还要接着用。
  const tailStart = Math.max(0, input.length - keepTail);
  let messages: T[] = input.map((message, index) => {
    if (index >= tailStart || message.role !== 'tool') return message;
    if (estimateTextTokens(message.content) <= truncateAt) return message;
    truncatedOutputs += 1;
    return { ...message, content: truncateTextToTokens(message.content, truncateAt) };
  });

  // 阶段 2：从最旧的工具往返组开始丢弃。system 与压缩摘要锚点（前两条）永不丢。
  let droppedToolGroups = 0;
  const guardFrom = Math.min(2, messages.length);
  let estimatedTokens = estimateMessagesTokens(messages, options.tools);
  while (estimatedTokens > limitTokens) {
    const range = oldestToolExchange(messages, guardFrom, Math.max(0, messages.length - keepTail));
    if (!range) break;
    messages = [...messages.slice(0, range.start), ...messages.slice(range.end)];
    droppedToolGroups += 1;
    estimatedTokens = estimateMessagesTokens(messages, options.tools);
  }

  return { messages, estimatedTokens, truncatedOutputs, droppedToolGroups };
}

/** 最旧的「assistant tool_calls + 紧随其后的 tool 结果」整组区间；没有则 null。 */
function oldestToolExchange(
  messages: BudgetableMessage[],
  from: number,
  to: number,
): { start: number; end: number } | null {
  for (let start = Math.max(0, from); start < to; start += 1) {
    const calls = messages[start]?.tool_calls;
    if (!Array.isArray(calls) || calls.length === 0) continue;
    let end = start + 1;
    while (end < to && messages[end]?.role === 'tool') end += 1;
    // 结果被 keepTail 挡住就不动这一组（宁可少丢，也不能拆散配对）。
    if (end === start + 1) continue;
    // 组的结果恰好跨过 keepTail 边界时，上面的循环会停在 to，只删掉 assistant
    // 而把尾部 tool 结果留在上下文里 —— 正是「有 tool 结果没有 tool_calls」的
    // 400 请求。整组不能完整移除就跳过，继续找更旧的组。
    if (end === to && messages[end]?.role === 'tool') continue;
    return { start, end };
  }
  return null;
}