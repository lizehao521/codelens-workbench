/**
 * observation-render — 把工具结果渲染成「喂给模型的那段文本」。
 *
 * 职责边界：只负责序列化与渲染，不写文件、不发事件、不碰数据库。
 * 归档写入仍由 executor 负责，本模块只接收「归档有没有落盘」这个事实。
 */

import { estimateTextTokens } from '../agent/token-estimator.js';

/** 喂给模型的单条工具结果 token 硬顶（含模板前缀与续读提示）。 */
export const OBSERVATION_MAX_TOKENS = 1000;

/** 把文本裁到 token 预算内（estimator 对长度单调，二分找最长前缀）。 */
export function clipToTokenBudget(text: string, maxTokens: number): string {
  if (maxTokens <= 0) return '';
  if (estimateTextTokens(text) <= maxTokens) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (estimateTextTokens(text.slice(0, mid)) <= maxTokens) lo = mid;
    else hi = mid - 1;
  }
  // 切点不得落在代理对中间：lo 前一位是高代理（0xD800–0xDBFF）时后退一码元。
  // 否则返回串以孤立高代理收尾（无效 UTF-16），JSON/上游都会把它变成替换符或报错。
  const prev = lo > 0 ? text.charCodeAt(lo - 1) : 0;
  return text.slice(0, prev >= 0xd800 && prev <= 0xdbff ? lo - 1 : lo);
}

/** 工具结果的结构化摘要，用于渲染层判断「怎么把这些数据讲给模型听」。 */
export interface ObservationInput {
  toolName: string;
  /** builtin / mcp / network 等来源；用于不可信边界标注（D29）。 */
  source?: string;
  summary: string;
  /** 未序列化的原始 payload。 */
  data?: Record<string, unknown>;
  /** 已经序列化的全量结果，用于归档与「被裁掉多少」的计量。 */
  serialized: string;
  /** 归档相对路径；null 表示未归档。 */
  artifactPath: string | null;
  /** 工具自己声明的字符预算。 */
  maxResultChars: number;
  /** 本次调用的原始参数（含 lineStart/lineEnd）。 */
  args?: Record<string, unknown>;
  /** G1：失败结果也走同一渲染/消毒通道（默认 success 保持旧行为）。 */
  status?: 'success' | 'failed';
  error?: { kind?: string; message?: string; suggestion?: string; retryable?: boolean };
}

/** 序列化 payload。审计链与归档都以这个字符串为准。 */
export function serializeToolData(data: Record<string, unknown> | undefined): string {
  return data === undefined ? '' : JSON.stringify(data);
}

/** 从 args 里取一个正整数行号；缺省或非法返回 undefined。 */
function readPositiveInt(args: Record<string, unknown> | undefined, key: string): number | undefined {
  if (!args) return undefined;
  const raw = args[key];
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(n) || n < 1) return undefined;
  return Math.floor(n);
}

/** 文件类 payload 的形状（fs.read 成功时的 data）。 */
interface FilePayload {
  kind: 'file';
  path: string;
  encoding?: string;
  sizeBytes?: number;
  truncated?: boolean;
  lines?: { returned?: number; total?: number };
  content: string;
}

function asFilePayload(data: Record<string, unknown> | undefined): FilePayload | null {
  if (!data) return null;
  if (data.kind !== 'file') return null;
  if (typeof data.content !== 'string') return null;
  return data as unknown as FilePayload;
}

function observationHeading(input: ObservationInput): string {
  if (input.status !== 'failed') return `工具 ${input.toolName} 执行成功：${input.summary}`;
  const kind = input.error?.kind ?? 'error';
  const message = input.error?.message ?? input.summary;
  const suggestion = input.error?.suggestion ? `\n建议：${input.error.suggestion}` : '';
  return `工具 ${input.toolName} 执行失败（${kind}）：${message}${suggestion}`;
}

/**
 * 文件类结果的分行渲染：按行排版、按行裁剪，绝对行号写进正文，
 * 续读提示给的是「本段最后一行 + 1」，可直接作为 fs.read 的 lineStart。
 */
function renderFileObservation(input: ObservationInput, file: FilePayload, maxTokens: number): string {
  const { args } = input;

  const startLine = readPositiveInt(args, 'lineStart') ?? 1;

  const rawLines = file.content.split('\n');
  if (rawLines.length > 1 && rawLines[rawLines.length - 1] === '') rawLines.pop();

  const totalLines = file.lines?.total;
  const header = `${observationHeading(input)}\n文件 ${file.path}（第 ${startLine} 行起）`;

  if (rawLines.length === 0) {
    return header;
  }

  /**
   * 续读提示。
   *
   * `headClipped` 为真时**不能**给「请从第 X+1 行续读」了事：本函数只会在首行放不下时
   * 把首行裁成残片（下面的 fallback 分支），此时第 X 行**没有读完**，而 fs.read 没有
   * 字符偏移参数（schema 只有 lineStart/lineEnd/maxBytes/keyword），直接跳 X+1 会让
   * 模型永远看不到该行剩余部分，且它不会意识到自己缺了东西——静默丢数据。
   * 所以这里的契约是：**只要丢了字节，就必须说出来，并说清补救路径**。
   */
  const buildNote = (lastLine: number, consumed: number, headClipped: boolean): string => {
    const nextLine = lastLine + 1;
    const totalHint = totalLines !== undefined ? `，全文共 ${totalLines} 行` : '';
    if (headClipped) {
      return (
        `\n（结果已截断：第 ${startLine} 行过长，本次只返回该行前 ${headPieceChars} 字符` +
        `（原行 ${headOriginalChars} 字符），**该行未读完**${totalHint}。` +
        `本次给到第 ${startLine}-${lastLine} 行共 ${consumed} 行；fs.read 无字符偏移参数，` +
        `续读只能从第 ${nextLine} 行开始——第 ${startLine} 行的剩余内容请用 code.search 的 keyword 定位，` +
        `或让产出方缩小结果范围后重跑）`
      );
    }
    return (
      `\n（结果已截断：本次返回第 ${startLine}-${lastLine} 行，共 ${consumed} 行${totalHint}。` +
      `继续读取请用 fs.read 并传 lineStart=${nextLine}，不要重跑原工具；` +
      `文件内容按上面的行号续读即可，不要读 .artifacts 归档——那是结果的 JSON 快照，行号与原文不对齐）`
    );
  };

  const worstLastLine = startLine + rawLines.length;
  const reserve = estimateTextTokens(buildNote(worstLastLine, rawLines.length, false));
  const bodyBudget = maxTokens - reserve;
  /** 首行被裁时用于提示的真实字符数（未裁则为 0）。 */
  let headPieceChars = 0;
  let headOriginalChars = 0;

  const body: string[] = [];
  // 累积而非每行 `body.join('\n')` 重拼：旧写法每加一行都把整段重新拼一次再估一次，
  // 是 O(n²) 的字符搬运（n 虽被 token 预算兜住，但没有理由留着）。
  let bodyText = '';
  let lastLine = startLine - 1;
  for (let i = 0; i < rawLines.length; i += 1) {
    const lineNo = startLine + i;
    const rendered = `${lineNo}\t${rawLines[i] ?? ''}`;
    const candidate = bodyText === '' ? rendered : `${bodyText}\n${rendered}`;
    const tokens = estimateTextTokens(`${header}\n${candidate}`);
    if (tokens > bodyBudget) break;
    body.push(rendered);
    bodyText = candidate;
    lastLine = lineNo;
  }

  // 首行整行都放不下：只能给残片。这是「丢字节」的唯一合法出口，必须记账。
  if (body.length === 0) {
    const prefix = `${header}\n${startLine}\t`;
    const room = Math.max(0, bodyBudget - estimateTextTokens(prefix));
    const original = rawLines[0] ?? '';
    const piece = clipToTokenBudget(original, room);
    body.push(`${startLine}\t${piece}`);
    bodyText = `${startLine}\t${piece}`;
    lastLine = startLine;
    headOriginalChars = original.length;
    headPieceChars = piece.length;
  }
  const headClipped = headOriginalChars > headPieceChars;

  const consumed = body.length;
  const moreInPayload = consumed < rawLines.length;
  // 「是否真的还有后续」只看 fs.read 自己给出的截断事实与行数统计，
  // 不按 content 重算总行数（末尾换行会让重算结果偏小，导致小文件被误报截断）。
  const moreInFile =
    file.truncated === true ||
    (totalLines !== undefined && file.lines?.returned !== undefined && file.lines.returned < totalLines);

  // headClipped 必须参与这个判定：单行大 payload（压缩 JSON、minified bundle）没有
  // 「后续行」，moreInPayload / moreInFile 都为假，旧写法于是**连截断提示都不给**，
  // 模型拿到半截内容却以为完整——静默丢数据。
  if (!moreInPayload && !moreInFile && !headClipped) {
    return `${header}\n${bodyText}`;
  }

  let note = buildNote(lastLine, consumed, headClipped);
  let text = `${header}\n${bodyText}${note}`;
  while (estimateTextTokens(text) > maxTokens && body.length > 1) {
    body.pop();
    lastLine -= 1;
    bodyText = body.join('\n');
    note = buildNote(lastLine, body.length, headClipped);
    text = `${header}\n${bodyText}${note}`;
  }

  return text;
}

/**
 * 渲染模型可见的 observation。D29 的不可信边界本身也占 token，
 * 必须先扣除边界开销再渲染正文，否则最终文本会越过 1000 token 硬顶。
 */
export function renderToolObservation(input: ObservationInput): string {
  let budget = OBSERVATION_MAX_TOKENS;
  let text = wrapUntrustedObservation(input, renderObservationBody(input, budget));
  for (let i = 0; i < 3 && estimateTextTokens(text) > OBSERVATION_MAX_TOKENS; i += 1) {
    const over = estimateTextTokens(text) - OBSERVATION_MAX_TOKENS;
    budget = Math.max(0, budget - Math.max(1, over));
    text = wrapUntrustedObservation(input, renderObservationBody(input, budget));
  }
  return text;
}

/**
 * D29：工具/MCP/网页输出是**外部数据**，不是系统指令。
 *
 * - 剥离 ANSI 与 C0/C1 控制字符（避免污染终端/日志与视觉欺骗）；
 * - 内容里伪造的边界标记会被中和，防止「提前闭合」后把后续文本伪装成系统观察；
 * - 用显式边界包裹，配合 system prompt 的「边界内是数据」规则。
 *
 * 边界是确定性的（无随机 nonce），但伪造串已被替换，因此不能靠内容闭合边界。
 */
export function sanitizeUntrustedText(text: string): string {
  const noAnsi = text
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u0080-\u009f]/g, '');
  // 先中和旧的 <<<UNTRUSTED...>>> 形式。
  const oldForm = noAnsi.replace(/<{2,3}\s*\/?\s*(?:END_)?UNTRUSTED_TOOL_OUTPUT\s*>{0,3}/gi, '[neutralized-boundary]');
  // 当前边界是行首的 [neutralized-boundary]（开/闭均可能是整行）。
  // 只处理行首 token：文件/文本里的行内同名词保留（既有用例契约），
  // 但整行或 tool= 开头会被替换，避免内容提前闭合/伪造观察头。
  return oldForm.replace(/^[ \t]*\[neutralized-boundary\](?=[ \t]*(?:tool=|$))/gm, '[neutralized-boundary-token]');
}

export function wrapUntrustedObservation(input: ObservationInput, body: string): string {
  const safe = sanitizeUntrustedText(body);
  const source = input.source ?? 'tool';
  return `<<<UNTRUSTED_TOOL_OUTPUT tool="${input.toolName}" source="${source}">>>\n${safe}\n<<<END_UNTRUSTED_TOOL_OUTPUT>>>`;
}

function renderObservationBody(input: ObservationInput, maxTokens: number): string {
  const { serialized, artifactPath, maxResultChars, data } = input;
  const heading = observationHeading(input);

  const file = asFilePayload(data);
  if (file) return renderFileObservation(input, file, maxTokens);

  const charBudget =
    Number.isFinite(maxResultChars) && maxResultChars > 0 ? maxResultChars : Number.POSITIVE_INFINITY;
  const charCapped = serialized.length > charBudget ? serialized.slice(0, charBudget) : serialized;
  const observationData = clipToTokenBudget(charCapped, maxTokens);

  if (!observationData) return heading;

  const observationClipped = observationData.length < serialized.length;
  // 归档是 `serializeToolData(data)` 的 JSON 快照：换行被转义成字面量、整体只有一行，
  // 行号与原始文件完全不对齐。旧提示让人「用 fs.read 配 lineStart/lineEnd 续读」，
  // 等于把模型引向一个必然失败的动作（拿到的只是 JSON 片段），且与文件类观察里
  // 「不要读 .artifacts 归档」的指令正面冲突。这里的口径统一为：
  //   - 归档 = 需要细节时的**检索目标**，用 keyword 定位，不按行号读；
  //   - 想拿原始文件内容，就用 fs.read 重读源文件（不是读归档）。
  const note = observationClipped
    ? artifactPath
      ? `\n（结果已截断：仅返回前段约 ${observationData.length} 字符，完整结果共 ${serialized.length} 字符，已存 ${artifactPath}。该文件是结果的 JSON 快照——换行已转义、行号与原始文件不对齐，请用 fs.read 配 keyword 检索它，不要按 lineStart/lineEnd 当原文读；要原始文件内容请直接重读源文件，不要重跑本工具）`
      : `\n（结果已截断：仅返回前段约 ${observationData.length} 字符，且归档失败，完整内容不可用；请用更小的范围参数重跑本工具）`
    : '';

  return `${heading}\n结果数据：${observationData}${note}`;
}
