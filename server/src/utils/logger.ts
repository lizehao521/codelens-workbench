/**
 * 结构化单行 JSON 日志（可观测性 · 请求侧）。
 *
 * 契约：
 *   - 每行一条 JSON 字符串：{ ts: ISO, level, event, ...fields }；
 *     保留键 ts/level/event 不可被 fields 覆盖；requestId 仅在显式非空字符串时采用，
 *     否则由当前 AsyncLocalStorage 补齐（ALS 也无则不写该键）；undefined 字段剔除；
 *   - formatLogLine 对循环引用 / BigInt / 被篡改的 Date 等序列化失败回退为合法 JSON
 *     （logSerializeFailed:true，仍保留真实 level/event），永不抛出；
 *   - errorToLogFields 对 errMessage/stack 做轻量凭据掩码（Bearer / sk- / key=value）；
 *   - logInfo/logWarn/logError 全部 try/catch —— 日志失败绝不影响业务路径。
 */

import { getRequestId } from './request-context.js';

export type LogLevel = 'info' | 'warn' | 'error';
export type LogFields = Record<string, unknown>;

export interface ErrorLogFields {
  errName: string;
  errMessage: string;
  stack?: string;
}

const MAX_MESSAGE_CHARS = 1000;
const MAX_STACK_CHARS = 4000;
/** 框架保留键：调用方 fields 不能覆盖，避免伪造时间/级别/事件名。 */
const RESERVED_LOG_KEYS = new Set(['ts', 'level', 'event']);
const FALLBACK_TS = '1970-01-01T00:00:00.000Z';

/** 轻量凭据掩码：只替换明确的凭据形态，不触碰普通英文/中文消息。 */
const CREDENTIAL_PATTERNS: Array<[RegExp, string]> = [
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 ***'],
  [/\bsk-[A-Za-z0-9_-]{8,}/g, 'sk-***'],
  [
    /(\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|authorization)\b["']?\s*[:=]\s*["']?)([^\s&"',;)}\]]+)/gi,
    '$1***',
  ],
];

function maskCredentials(value: string): string {
  let out = value;
  for (const [pattern, replacement] of CREDENTIAL_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function truncate(value: string, limit: number): string {
  return value.length > limit ? value.slice(0, limit) : value;
}

function jsonEscape(value: string): string {
  return value.replace(/[\\"\u0000-\u001f]/g, (ch) => {
    switch (ch) {
      case '\\':
        return '\\\\';
      case '"':
        return '\\"';
      case '\n':
        return '\\n';
      case '\r':
        return '\\r';
      case '\t':
        return '\\t';
      default:
        return `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
    }
  });
}

/** 非 Error 值的安全字符串化：优先 JSON，失败退回 String，再失败返回占位符。 */
function safeStringify(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    const json = JSON.stringify(value);
    if (typeof json === 'string') return json;
  } catch {
    /* 循环引用 / BigInt / toJSON 抛错 → 退回 String */
  }
  try {
    return String(value);
  } catch {
    return '[unserializable]';
  }
}

/**
 * 把任意抛出值折叠为可序列化的日志字段，永远不抛。
 * Error：errName=name、errMessage=message（凭据掩码后截断 1000），stack 仅 includeStack!==false 且存在时给出（掩码后截断 4000）。
 * 非 Error：errName=typeof（null/undefined → 'UnknownError'），errMessage=安全字符串化（掩码后截断 1000）。
 */
export function errorToLogFields(err: unknown, includeStack = true): ErrorLogFields {
  try {
    if (err instanceof Error) {
      const rawMessage = typeof err.message === 'string' ? err.message : String(err.message ?? '');
      const fields: ErrorLogFields = {
        errName: typeof err.name === 'string' && err.name.length > 0 ? err.name : 'Error',
        errMessage: truncate(maskCredentials(rawMessage), MAX_MESSAGE_CHARS),
      };
      if (includeStack !== false && typeof err.stack === 'string' && err.stack.length > 0) {
        fields.stack = truncate(maskCredentials(err.stack), MAX_STACK_CHARS);
      }
      return fields;
    }
    return {
      errName: err === null || err === undefined ? 'UnknownError' : typeof err,
      errMessage: truncate(maskCredentials(safeStringify(err)), MAX_MESSAGE_CHARS),
    };
  } catch {
    return { errName: 'UnknownError', errMessage: '[unloggable_error]' };
  }
}

/** 拼装一行 JSON 日志；任何序列化异常都回退为合法 JSON，永不抛出。 */
export function formatLogLine(level: LogLevel, event: string, fields?: LogFields): string {
  let requestId: string | undefined;
  try {
    requestId = getRequestId();
  } catch {
    requestId = undefined;
  }
  let ts = FALLBACK_TS;
  try {
    // Date 被篡改时 toISOString 也抛 —— 放在 try 内才满足「永不抛」。
    ts = new Date().toISOString();
    const record: Record<string, unknown> = { ts, level, event };
    let explicitRequestId: string | undefined;
    if (fields && typeof fields === 'object') {
      for (const [key, value] of Object.entries(fields)) {
        if (RESERVED_LOG_KEYS.has(key)) continue;
        if (key === 'requestId') {
          if (typeof value === 'string' && value.length > 0) explicitRequestId = value;
          continue;
        }
        if (value !== undefined) record[key] = value;
      }
    }
    const finalRequestId = explicitRequestId ?? requestId;
    if (finalRequestId !== undefined) record.requestId = finalRequestId;
    return JSON.stringify(record);
  } catch {
    const fallback: Record<string, unknown> = { ts, level, event, logSerializeFailed: true };
    if (requestId !== undefined) fallback.requestId = requestId;
    try {
      return JSON.stringify(fallback);
    } catch {
      // 极端运行时（JSON.stringify 被替换）：手工转义，仍保留真实 level/event。
      const safeTs = jsonEscape(typeof ts === 'string' ? ts : FALLBACK_TS);
      const safeLevel = jsonEscape(String(level));
      const safeEvent = jsonEscape(String(event));
      return `{"ts":"${safeTs}","level":"${safeLevel}","event":"${safeEvent}","logSerializeFailed":true}`;
    }
  }
}

function emit(level: LogLevel, event: string, fields: LogFields | undefined): void {
  try {
    const line = formatLogLine(level, event, fields);
    if (level === 'error') {
      // eslint-disable-next-line no-console
      console.error(line);
    } else if (level === 'warn') {
      // eslint-disable-next-line no-console
      console.warn(line);
    } else {
      // eslint-disable-next-line no-console
      console.log(line);
    }
  } catch {
    /* 日志失败绝不影响业务 */
  }
}

export function logInfo(event: string, fields?: LogFields): void {
  emit('info', event, fields);
}

export function logWarn(event: string, fields?: LogFields): void {
  emit('warn', event, fields);
}

export function logError(event: string, fields?: LogFields): void {
  emit('error', event, fields);
}
